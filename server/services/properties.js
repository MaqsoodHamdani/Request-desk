// Everything the firm knows about a property: people, facts, tenants, vendors, notes and its log.
import { sortQueue } from '../domain/queue.js';
import { mayMove } from '../domain/people.js';
import { tx } from '../db/connection.js';
import { badRequest, forbidden, notFound } from './errors.js';
import { splitNotes, toNote } from './notes.js';
import { searchable, toItem } from './requests.js';
import { toJob, tradeLabel } from './vendors.js';

/** The three facts every property should have. The labels also name a change in the log. */
export const FACTS = { accessInfo: 'Access', shutoffInfo: 'Shut-offs', heatingInfo: 'Heating' };
const ROLES = { mainStaffId: ['Main person', 'mainName'], backupStaffId: ['Backup', 'backupName'] };

const person = (id, name) => (id ? { id, name } : null);
export const people = (p) => ({ main: person(p.mainStaffId, p.mainName), backup: person(p.backupStaffId, p.backupName) });
const groupBy = (rows, key) => Map.groupBy(rows, (r) => r[key]);

export function makeProperties({ db, repos, clock }) {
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
  function log(id) {
    const actor = (a) => person(a.actorId, a.actorName);
    const acts = repos.activity.listForProperty(id).map((a) => ({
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

  function get(id) {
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
      openRequests: sortQueue(repos.requests.openAt(id), now).map((r) => toItem(r, now)),
      log: log(id),
    };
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
      ...people(p), accessInfo: p.accessInfo, shutoffInfo: p.shutoffInfo, heatingInfo: p.heatingInfo,
      notes: own.notes,
      tenantNotes: r.tenantId ? repos.notes.forTenant(r.tenantId).map(toNote) : [],
      invoicing: invoicingFor(r),
      vendorIds: repos.propertyVendors.atProperty(p.id).map((v) => v.id),
      fixedBefore: repos.requests.pastJobs({ propertyId: p.id, category: r.category }, { before: r.closedAt ?? undefined, limit: 3 }).map(toJob),
    };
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
    tx(db, () => {
      repos.properties.update(id, changes);
      for (const e of entries) record(id, actor, e);
    });
    return get(id);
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
    return get(id);
  }

  /** Past jobs stay in the log and on the vendor's page. */
  function detach(id, vendorId, actor) {
    mustGet(id);
    if (!repos.propertyVendors.has(id, vendorId)) throw notFound('That vendor is not attached to this property');
    tx(db, () => {
      repos.propertyVendors.detach(id, vendorId);
      record(id, actor, { type: 'vendor_detached', fromValue: repos.contractors.get(vendorId).name });
    });
    return get(id);
  }

  return { list, get, forRequest, invoicingFor, update, attach, detach, attachVendor };
}
