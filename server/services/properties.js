// Everything the firm knows about a property: people, facts, tenants, vendors, notes and its log.
import { sortQueue } from '../domain/queue.js';
import { mayMove } from '../domain/people.js';
import { tx } from '../db/connection.js';
import { badRequest, forbidden, notFound } from './errors.js';
import { splitNotes, toNote } from './notes.js';
import { searchable, toItem } from './requests.js';
import { toJob, tradeLabel } from './vendors.js';
import { contactKey } from '../db/repos.js';
import { localDate } from '../domain/targets.js';
import { isDay } from './modes.js';

/** What a property can be used for. A change of use is usually seasonal. */
export const USES = { holiday_let: 'Holiday let', monthly_let: 'Monthly let', long_let: 'Long-term let', other: 'Other use' };
const toUse = (u) => ({ use: u.use, label: USES[u.use], startsOn: u.startsOn, endsOn: u.endsOn });

/** The three facts every property should have. The labels also name a change in the log. */
export const FACTS = { accessInfo: 'Access', shutoffInfo: 'Shut-offs', heatingInfo: 'Heating' };
const ROLES = { mainStaffId: ['Main person', 'mainName'], backupStaffId: ['Backup', 'backupName'] };

// Commercially important properties go first between field visits due the same day with the same priority.
export const IMPORTANCE = { standard: 'Standard', key: 'Key property' };
const person = (id, name) => (id ? { id, name } : null);
export const people = (p) => ({ main: person(p.mainStaffId, p.mainName), backup: person(p.backupStaffId, p.backupName) });
const groupBy = (rows, key) => Map.groupBy(rows, (r) => r[key]);

export function makeProperties({ db, repos, clock, access, seasons }) {
  function mustGet(id) {
    const p = repos.properties.get(id);
    if (!p) throw notFound('That property does not exist');
    return p;
  }

  function list() {
    const tenants = groupBy(repos.tenants.list(), 'propertyId');
    const vendors = groupBy(repos.propertyVendors.list(), 'propertyId');
    const open = groupBy(repos.requests.list('open'), 'propertyId');
    const notes = groupBy(repos.notes.atProperties(), 'placeId');
    const known = groupBy(repos.properties.whoKnows(), 'propertyId');
    return repos.properties.listFull().map((p) => {
      const who = known.get(p.id) ?? [];
      return {
        id: p.id, ref: p.ref, address: p.address, city: p.city, country: p.country, ...people(p),
        tenants: (tenants.get(p.id) ?? []).map((t) => ({ id: t.id, fullName: t.fullName })),
        vendors: (vendors.get(p.id) ?? []).map((v) => ({ id: v.contractorId, name: v.contractorName })),
        openRequests: open.get(p.id)?.length ?? 0,
        missing: Object.keys(FACTS).filter((k) => !p[k]).map((k) => FACTS[k]),
        knownBy: who.length === 1 ? { id: who[0].staffId, name: who[0].staffName } : null,
        nothingRecorded: who.length === 0,
        more: searchable([
          ...(tenants.get(p.id) ?? []).flatMap((t) => [['Phone', t.phone], ['Email', t.email]]),
          ...Object.entries(FACTS).map(([k, label]) => [label, p[k]]),
          ...(notes.get(p.id) ?? []).map((n) => [n.invoicing ? 'Invoicing' : n.tenantName ? `About ${n.tenantName}` : 'Note', n.body]),
        ]),
      };
    });
  }

  /** Read from what staff did and wrote, newest first. Nothing is kept twice. */
  function log(id, staff) {
    const actor = (a) => person(a.actorId, a.actorName);
    const hidden = (a) => a.requestId && access.access(staff, { assigneeId: a.requestAssigneeId, status: a.requestStatus }) === 'none';
    const acts = repos.activity.listForProperty(id).filter((a) => !hidden(a)).map((a) => ({
      key: `a${a.id}`, kind: a.requestId ? 'request' : 'change', type: a.type, at: a.createdAt, actor: actor(a),
      request: a.requestId ? { id: a.requestId, summary: a.requestSummary } : null,
      fromValue: a.fromValue, toValue: a.toValue, reason: a.reason, note: null,
      vendor: a.type === 'closed' ? a.contractorName : null,
    }));
    const notes = repos.notes.forLog(id).flatMap((n) => {
      const entry = {
        kind: 'note', request: n.sourceRequestId ? { id: n.sourceRequestId, summary: n.sourceSummary } : null,
        fromValue: null, toValue: null, reason: null,
        note: { body: n.body, about: n.invoicing ? 'Invoicing' : n.tenantName ?? n.contractorName ?? null },
      };
      const added = { key: `n${n.id}`, type: 'note_added', at: n.createdAt, actor: person(n.authorId, n.authorName), ...entry };
      return n.removedAt
        ? [{ key: `r${n.id}`, type: 'note_removed', at: n.removedAt, actor: person(n.removedBy, n.removerName), ...entry }, added]
        : [added];
    });
    return [...notes, ...acts].sort((a, b) => b.at.localeCompare(a.at));
  }

  /** A colleague's started and done requests show here read only; their New ones don't. */
  function get(id, staff) {
    const p = mustGet(id);
    const now = clock.now();
    const own = splitNotes(repos.notes.forProperty(id));
    return {
      id: p.id, ref: p.ref, address: p.address, city: p.city, country: p.country, ...people(p),
      accessInfo: p.accessInfo, shutoffInfo: p.shutoffInfo, heatingInfo: p.heatingInfo,
      tenants: repos.tenants.atProperty(id).map((t) => ({
        id: t.id, fullName: t.fullName, phone: t.phone, email: t.email, language: t.language,
        flag: t.priorityFlag ? t.priorityReason ?? 'Priority tenant' : null,
        pastRequests: repos.requests.pastJobs({ tenantId: t.id }).map(toJob), notes: repos.notes.forTenant(t.id).map(toNote),
      })),
      vendors: repos.propertyVendors.atProperty(id).map((v) => ({
        id: v.id, name: v.name, tradeLabel: tradeLabel(v.trade), phone: v.phone, jobs: v.jobs, lastJobAt: v.lastJobAt,
      })),
      notes: own.notes,
      invoicing: [...own.invoicing, ...repos.notes.invoicingOfAttached(id).map(toNote)],
      openRequests: sortQueue(repos.requests.openAt(id).filter((r) => access.access(staff, r) !== 'none'), now).map((r) => toItem(r, now)),
      importance: p.importance,
      currentUse: currentUse(p),
      uses: repos.propertyUses.forProperty(id).map(toUse),
      log: log(id, staff),
    };
  }

  /** The use in force today, by the property's own date: worked out when read, so an ended one stops by itself. */
  function currentUse(p) {
    const today = localDate(clock.now(), p.country);
    const u = repos.propertyUses.forProperty(p.id).find((x) => x.startsOn <= today && (!x.endsOn || today <= x.endsOn));
    return u ? toUse(u) : null;
  }

  /** The main person or a team lead plans a use. Uses at one property never overlap; old ones stay as history. */
  function addUse(id, { use, startsOn, endsOn }, actor) {
    const p = mustGet(id);
    if (!mayMove(actor, p.mainStaffId)) throw forbidden(`Only ${p.mainName} or a team lead can change what this property is used for`);
    if (!USES[use]) throw badRequest('Choose what the property is used for', 'use');
    if (!isDay(startsOn)) throw badRequest('Give the first day as a date', 'startsOn');
    if (endsOn !== null && !isDay(endsOn)) throw badRequest('Give the last day as a date, or none', 'endsOn');
    if (endsOn !== null && endsOn < startsOn) throw badRequest('The last day comes before the first', 'endsOn');
    const clash = repos.propertyUses.overlapping(id, startsOn, endsOn)[0];
    if (clash) throw badRequest(`It overlaps ${USES[clash.use]} from ${clash.startsOn}${clash.endsOn ? ` to ${clash.endsOn}` : ''}`, 'startsOn');
    tx(db, () => {
      repos.propertyUses.insert({ propertyId: id, use, startsOn, endsOn, createdBy: actor.id, createdAt: clock.now().toISOString() });
      record(id, actor, { type: 'use_changed', toValue: USES[use], reason: `${startsOn} to ${endsOn ?? 'no end date'}` });
    });
    return get(id, actor);
  }

  /** Invoicing exceptions of the request's property and vendor. A vendor has them without a property too. */
  function invoicingFor(r) {
    const own = r.propertyId ? splitNotes(repos.notes.forProperty(r.propertyId)).invoicing : [];
    const vendor = r.contractorId ? repos.notes.forVendor(r.contractorId).filter((n) => n.invoicing && !n.removedAt) : [];
    return [...own, ...vendor.map(toNote)];
  }

  /** What someone handling this request should know. Null until a property is linked. */
  function forRequest(r) {
    if (!r.propertyId) return null;
    const p = mustGet(r.propertyId);
    const own = splitNotes(repos.notes.forProperty(p.id));
    return {
      ...people(p), accessInfo: p.accessInfo, shutoffInfo: p.shutoffInfo, heatingInfo: p.heatingInfo, use: currentUse(p),
      notes: own.notes,
      tenantNotes: r.tenantId ? repos.notes.forTenant(r.tenantId).map(toNote) : [],
      invoicing: invoicingFor(r),
      vendorIds: repos.propertyVendors.atProperty(p.id).map((v) => v.id),
      fixedBefore: repos.requests.pastJobs({ propertyId: p.id, category: r.category }, { before: r.closedAt ?? undefined, limit: 3 }).map(toJob),
    };
  }

  /** A phone typed without a country code belongs to the property's country. */
  const phoneKey = (phone, country) => contactKey(/^\s*(\+|00)/.test(phone) ? phone.replace(/^\s*00/, '+') : `${country === 'PT' ? '+351' : '+34'} ${phone}`);

  /** A new property with everything its page shows. Its requests, past jobs and log fill in as work happens. */
  function create({ tenants, vendorIds, note, invoicing, ...p }, actor) {
    if (repos.properties.list().some((o) => o.ref.toUpperCase() === p.ref)) throw badRequest(`${p.ref} is already used by another property`, 'ref');
    for (const key of Object.keys(ROLES)) if (p[key] && !repos.staff.get(p[key])) throw badRequest('That staff member does not exist', key);
    if (p.mainStaffId && p.mainStaffId === p.backupStaffId) throw badRequest('The main person and the backup must be different people', 'backupStaffId');
    for (const v of vendorIds) if (!repos.contractors.get(v)) throw badRequest('That vendor does not exist', 'vendorIds');
    const rows = tenants.map((t, i) => {
      const phone = t.phone && phoneKey(t.phone, p.country);
      if (phone && !/^\+\d{9,15}$/.test(phone)) throw badRequest('Enter a full phone number', `tenants.${i}.phone`);
      if (t.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t.email)) throw badRequest('Enter a full email address', `tenants.${i}.email`);
      if (!phone && !t.email) throw badRequest('Add a phone number or an email, so their messages find this property', `tenants.${i}.phone`);
      const { priority, ...rest } = t;
      return { ...rest, phone: phone || null, email: t.email ? contactKey(t.email) : null, priorityFlag: priority ? 1 : 0, priorityReason: priority ? t.priorityReason : null };
    });
    const createdAt = clock.now().toISOString();
    const id = tx(db, () => {
      const id = repos.properties.insert(p);
      record(id, actor, { type: 'property_added', toValue: p.ref });
      for (const t of rows) repos.tenants.insert({ propertyId: id, ...t });
      for (const v of vendorIds) repos.propertyVendors.attach(id, v);
      for (const [body, isInvoicing] of [[note, false], [invoicing, true]]) if (body) repos.notes.insert({ propertyId: id, body, invoicing: isInvoicing, authorId: actor.id, createdAt });
      return id;
    });
    return get(id, actor);
  }

  const record = (propertyId, actor, entry) => repos.activity.insert({ propertyId, actorId: actor.id, createdAt: clock.now().toISOString(), ...entry });

  /** People and facts. Anyone may fill an empty place; only that person or a lead may move someone out. */
  function update(id, patch, actor) {
    const p = mustGet(id);
    const changes = {};
    const entries = [];
    for (const [key, [label, nameKey]] of Object.entries(ROLES)) {
      if (!(key in patch) || patch[key] === p[key]) continue;
      const to = patch[key] === null ? null : repos.staff.get(patch[key]);
      if (patch[key] !== null && !to) throw badRequest('That staff member does not exist', key);
      if (to && !seasons.active(to)) throw badRequest(`${to.name}'s last day has passed`, key);
      if (!mayMove(actor, p[key])) throw forbidden(`Only ${p[nameKey]} or a team lead can change this`);
      changes[key] = patch[key];
      entries.push({ type: 'people_changed', fromValue: p[nameKey], toValue: to?.name ?? null, reason: label });
    }
    const after = { ...p, ...changes };
    if (after.mainStaffId && after.mainStaffId === after.backupStaffId) {
      throw badRequest('The main person and the backup must be different people', 'backupStaffId' in changes ? 'backupStaffId' : 'mainStaffId');
    }
    for (const [key, label] of Object.entries(FACTS)) {
      if (!(key in patch) || patch[key] === p[key]) continue;
      changes[key] = patch[key];
      entries.push({ type: 'fact_changed', fromValue: p[key], toValue: patch[key], reason: label });
    }
    if ('importance' in patch && patch.importance !== p.importance) {
      if (actor.role !== 'lead') throw forbidden('Only a team lead can say which properties are key');
      changes.importance = patch.importance;
      entries.push({ type: 'fact_changed', fromValue: IMPORTANCE[p.importance], toValue: IMPORTANCE[patch.importance], reason: 'Importance' });
    }
    tx(db, () => {
      repos.properties.update(id, changes);
      for (const e of entries) record(id, actor, e);
      for (const [key, role] of [['mainStaffId', 'main'], ['backupStaffId', 'backup']]) {
        if (changes[key]) seasons.lend({ propertyId: id, role }, p[key], changes[key]);
      }
    });
    return get(id, actor);
  }

  /** Runs inside the caller's transaction, if there is one. @returns {boolean} false when it was attached already */
  function attachVendor(id, vendorId, actor) {
    if (repos.propertyVendors.has(id, vendorId)) return false;
    repos.propertyVendors.attach(id, vendorId);
    record(id, actor, { type: 'vendor_attached', toValue: repos.contractors.get(vendorId).name });
    return true;
  }

  function attach(id, vendorId, actor) {
    mustGet(id);
    if (!repos.contractors.get(vendorId)) throw badRequest('That vendor does not exist', 'vendorId');
    tx(db, () => attachVendor(id, vendorId, actor));
    return get(id, actor);
  }

  /** Past jobs stay in the log and on the vendor's page. */
  function detach(id, vendorId, actor) {
    mustGet(id);
    if (!repos.propertyVendors.has(id, vendorId)) throw notFound('That vendor is not attached to this property');
    tx(db, () => {
      repos.propertyVendors.detach(id, vendorId);
      record(id, actor, { type: 'vendor_detached', fromValue: repos.contractors.get(vendorId).name });
    });
    return get(id, actor);
  }

  return { list, get, create, forRequest, invoicingFor, update, attach, detach, attachVendor, addUse };
}
