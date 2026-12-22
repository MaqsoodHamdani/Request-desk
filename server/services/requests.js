// The queue, request detail, and every change staff make to a request.
import { tx } from '../db/connection.js';
import { contactKey } from '../db/repos.js';
import { sortQueue, waitingPoints, waitingReason } from '../domain/queue.js';
import { limits, isPast } from '../domain/targets.js';
import { LEVELS } from '../domain/weights.js';
import { mayMove } from '../domain/people.js';
import { doneReply } from '../domain/replies.js';
import { CATEGORIES } from '../domain/categories.js';
import { propertiesIn } from '../domain/places.js';
import { badRequest, notFound, forbidden, conflict } from './errors.js';
import { findClosedBefore } from './duplicates.js';

const LEVEL_LABEL = { emergency: 'Emergency', urgent: 'Urgent', normal: 'Normal', low: 'Low' };

const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'email' };

/** One queue row: everything the list needs, so the queue is one call. */
export function toItem(r, now) {
  const open = r.status !== 'closed';
  // A limit that has passed, the same ones that raise alerts. Otherwise the next one that matters: starting, then finishing.
  const all = limits({ ...r, country: r.propertyCountry });
  const due = all.find((l) => isPast(l.dueAt, now)) ?? all.find((l) => !['on_hold', 'decision'].includes(l.type)) ?? null;
  const wp = open ? waitingPoints(r.receivedAt, now) : 0;
  const wait = open ? waitingReason(r.receivedAt, now) : null;
  return {
    id: r.id,
    summary: r.summary,
    level: r.level,
    levelSource: r.levelSource,
    levelReason: r.levelReason,
    safetyHazard: r.safetyHazard,
    needsCheck: open ? r.needsCheck : null,
    aiConfidence: r.aiConfidence,
    checkedBy: r.checkedBy ? { id: r.checkedBy, name: r.checkedByName } : null,
    category: r.category,
    categoryLabel: CATEGORIES[r.category]?.label ?? r.category,
    categorySource: r.categorySource,
    reasons: wait ? [...r.reasons, wait] : r.reasons,
    baseScore: r.baseScore,
    waitingPoints: wp,
    totalScore: r.baseScore + wp,
    status: r.status,
    holdReason: r.holdReason,
    heldAt: r.heldAt,
    waitingDecision: Boolean(r.decisionAskedAt),
    // A finished original is no longer a useful place to merge into.
    duplicateOf: open && r.duplicateOf && r.duplicateOfStatus !== 'closed' ? r.duplicateOf : null,
    mergedInto: r.mergedInto,
    reportCount: 1 + r.mergedCount,
    channel: r.channel,
    sender: r.sender,
    property: r.propertyId ? { id: r.propertyId, ref: r.propertyRef, address: r.propertyAddress, city: r.propertyCity, country: r.propertyCountry } : null,
    tenant: r.tenantId ? { id: r.tenantId, fullName: r.tenantName } : null,
    assignee: r.assigneeId ? { id: r.assigneeId, name: r.assigneeName } : null,
    receivedAt: r.receivedAt,
    mode: r.mode,
    respondedAt: r.respondedAt,
    dueAt: due?.dueAt ?? null,
    dueType: due?.type ?? null,
    overdue: Boolean(due && isPast(due.dueAt, now)),
    closedAt: r.closedAt,
    triageNote: r.triageNote,
  };
}

/** Searched, but not shown in the table. Empty ones are left out. */
export const searchable = (pairs) => pairs.filter(([, text]) => text).map(([label, text]) => ({ label, text }));
const moreOf = (r) => searchable([
  ['Phone', r.tenantPhone], ['Email', r.tenantEmail], ['Sender', r.sender], ['Vendor', r.contractorName],
  ['Category', CATEGORIES[r.category]?.label], ['Message', r.rawText], ['How it was fixed', r.resolutionNote],
]);

export function makeRequests({ db, repos, triage, outbox, clock, properties, notes, decisions, away, access, field }) {
  function mustGet(id) {
    const r = repos.requests.get(id);
    if (!r) throw notFound('That request does not exist');
    return r;
  }

  /** Finishing, merging, or changing what the rules look at would leave the question behind. */
  function notWhileDeciding(r, what) {
    if (r.decisionAskedAt) throw conflict(`This request waits for a decision. Answer or withdraw it before ${what}`);
  }

  /** A possible duplicate of a request this person can't change is for the lead to merge: they aren't shown it. */
  const ownDuplicate = (item, staff) => (item.duplicateOf && access.access(staff, repos.requests.get(item.duplicateOf)) !== 'change'
    ? { ...item, duplicateOf: null } : item);

  /**
   * Only what this person may work on: a colleague's requests show on property pages, never in their lists.
   * @param {{status?: 'open'|'closed'|'all', assignee?: string, overdue?: boolean}} filters
   */
  function list({ status = 'open', assignee, overdue = false } = {}, staff) {
    const now = clock.now();
    const theirs = (r) => access.access(staff, r) === 'change';
    const openItems = sortQueue(repos.requests.list('open').filter(theirs), now).map((r) => ownDuplicate({ ...toItem(r, now), more: moreOf(r) }, staff));
    const closedItems = status === 'open' ? [] : repos.requests.list('closed').filter(theirs)
      .sort((a, b) => b.closedAt.localeCompare(a.closedAt))
      .map((r) => ({ ...toItem(r, now), more: moreOf(r) }));

    let items = status === 'closed' ? closedItems : [...openItems, ...closedItems];
    if (assignee === 'none') items = items.filter((i) => !i.assignee);
    else if (assignee) items = items.filter((i) => i.assignee?.id === Number(assignee));
    if (overdue) items = items.filter((i) => i.overdue);

    return {
      items,
      counts: {
        open: openItems.length,
        overdue: openItems.filter((i) => i.overdue).length,
        emergency: openItems.filter((i) => i.level === 'emergency').length,
        unassigned: openItems.filter((i) => !i.assignee).length,
      },
    };
  }

  /** Where a reply to this reporter goes, or null when they cannot be written to (phone, in person). */
  function replyTarget(r) {
    if (!(r.channel in CHANNEL_LABEL)) return null;
    const to = r.sender ?? (r.channel === 'email' ? r.tenantEmail : r.tenantPhone);
    return to ? { requestId: r.id, channel: r.channel, to, name: r.tenantName ?? null, ...doneReply({ fullName: r.tenantName, language: r.tenantLanguage }) } : null;
  }

  /** One reply per person and channel, even if they reported the problem twice. */
  function replyDrafts(r) {
    const seen = new Set();
    return [r, ...repos.requests.mergedInto(r.id)].map(replyTarget).filter((t) => {
      const key = t && `${t.channel}:${contactKey(t.to)}`;
      if (!t || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /** Request detail: the queue row plus full text, people, reports and activity. access: 'change' or 'read'. */
  function get(id, staff) {
    const r = access.mustRead(staff, repos.requests.get(id));
    const before = r.status === 'closed' ? null : findClosedBefore(repos, r);
    return {
      ...ownDuplicate(toItem(r, clock.now()), staff),
      access: access.access(staff, r),
      rawText: r.rawText,
      tenant: r.tenantId ? {
        id: r.tenantId, fullName: r.tenantName, phone: r.tenantPhone, email: r.tenantEmail,
        flag: r.tenantFlagged ? r.tenantFlagReason ?? 'Priority tenant' : null,
      } : null,
      reports: repos.requests.mergedInto(id).map((m) => ({
        id: m.id, channel: m.channel, from: m.tenantName ?? m.sender, text: m.rawText, receivedAt: m.receivedAt,
      })),
      closedBefore: before && { id: before.id, summary: before.summary, closedAt: before.closedAt },
      replies: r.status === 'closed' ? [] : replyDrafts(r),
      contractor: r.contractorId ? { id: r.contractorId, name: r.contractorName } : null,
      resolutionNote: r.resolutionNote,
      knowledge: properties.forRequest(r),
      // Only someone outside the tenant list can be remembered: the tenant list always wins.
      canRemember: Boolean(r.sender) && !repos.tenants.findByContact(r.sender),
      rememberedFor: (r.sender && repos.knownSenders.propertyOf(r.sender)) || null,
      suggested: r.propertyId || r.status === 'closed' ? [] : propertiesIn(r.rawText, repos.properties.list()),
      ...decisions.forRequest(r),
      ...field.forRequest(r),
      activity: repos.activity.listForRequest(id).map((a) => ({
        id: a.id, type: a.type, fromValue: a.fromValue, toValue: a.toValue, reason: a.reason, createdAt: a.createdAt,
        actor: a.actorId ? { id: a.actorId, name: a.actorName } : null,
      })),
    };
  }

  /**
   * Status, assignee, contractor, property, tenant, category. Every change is
   * logged. A change of property, tenant or category re-ranks the request, but a
   * level set by staff or by a safety rule stays.
   */
  function update(id, patch, actor) {
    const r = mustGet(id);
    if (r.status === 'closed') throw conflict('This request is closed and can no longer be changed');

    const changes = {};
    const log = [];
    const nowIso = clock.now().toISOString();

    const status = patch.status ?? r.status;
    if (status === 'closed') throw badRequest('Use Mark as done, so what was done is recorded', 'status');
    if (status === 'new' && r.status !== 'new') throw badRequest("A request that was started can't go back to New", 'status');
    if (patch.holdReason && status !== 'waiting') throw badRequest('Only a request on hold has a hold reason', 'holdReason');
    // Work always has an owner: someone takes it, or the team lead gives it to them, before it starts.
    if (status !== r.status && !('assigneeId' in patch ? patch.assigneeId : r.assigneeId)) throw badRequest('Assign this request to someone first', 'assigneeId');
    const holdReason = status === 'waiting' ? patch.holdReason ?? r.holdReason : null;
    if (status === 'waiting' && !holdReason) throw badRequest('Choose what this request is waiting for', 'holdReason');
    if (status !== r.status || holdReason !== r.holdReason) {
      changes.holdReason = holdReason;
      if (status !== r.status) {
        changes.status = status;
        changes.heldAt = status === 'waiting' ? nowIso : null;
        if (!r.respondedAt) changes.respondedAt = nowIso;
      }
      log.push({ type: 'status_changed', fromValue: r.status, toValue: status, reason: holdReason });
    }

    if ('assigneeId' in patch && patch.assigneeId !== r.assigneeId) {
      const to = patch.assigneeId === null ? null : repos.staff.get(patch.assigneeId);
      if (patch.assigneeId !== null && !to) throw badRequest('That staff member does not exist', 'assigneeId');
      if (actor.role !== 'lead' && patch.assigneeId !== null && patch.assigneeId !== actor.id) {
        throw forbidden('Only the team lead can assign a request to someone else');
      }
      // Once a coordinator has it, it is locked to them: they may already have sent the field team. Only they give it back.
      if (actor.role === 'lead' && r.assigneeId && r.assigneeId !== actor.id && !away.covers(actor.id, r.assigneeId)) {
        throw conflict(`${r.assigneeName} is handling this request. Only ${r.assigneeName.split(' ')[0]} can give it back`);
      }
      // T6: anyone can take unassigned work or give back their own; only a lead, or whoever covers, moves someone else's.
      if (!mayMove(actor, r.assigneeId) && !away.covers(actor.id, r.assigneeId)) {
        throw forbidden(`Only a lead can reassign a request that belongs to ${r.assigneeName}`);
      }
      changes.assigneeId = patch.assigneeId;
      log.push({ type: 'assigned', fromValue: r.assigneeName, toValue: to?.name ?? null });
    }

    if ('contractorId' in patch && patch.contractorId !== r.contractorId) {
      const to = patch.contractorId === null ? null : repos.contractors.get(patch.contractorId);
      if (patch.contractorId !== null && !to) throw badRequest('That vendor does not exist', 'contractorId');
      changes.contractorId = patch.contractorId;
      log.push({ type: 'contractor_set', fromValue: r.contractorName, toValue: to?.name ?? null });
    }

    // Property and tenant are linked together: a tenant brings their property,
    // and a new property drops a tenant who does not live there.
    let propertyId = r.propertyId;
    let tenantId = r.tenantId;
    let tenant = null;
    if ('tenantId' in patch) {
      tenant = patch.tenantId === null ? null : repos.tenants.get(patch.tenantId);
      if (patch.tenantId !== null && !tenant) throw badRequest('That tenant does not exist', 'tenantId');
      tenantId = patch.tenantId;
      if (tenant && !('propertyId' in patch)) propertyId = tenant.propertyId;
    }
    let property = null;
    if ('propertyId' in patch) {
      property = patch.propertyId === null ? null : repos.properties.get(patch.propertyId);
      if (patch.propertyId !== null && !property) throw badRequest('That property does not exist', 'propertyId');
      propertyId = patch.propertyId;
    }
    if (tenantId && propertyId !== (tenant ?? repos.tenants.get(tenantId)).propertyId) {
      if ('tenantId' in patch) throw badRequest('That tenant does not live at this property', 'tenantId');
      tenantId = null;
    }

    let rerank = false;
    if (propertyId !== r.propertyId) {
      const ref = propertyId ? (property ?? repos.properties.get(propertyId)).ref : null;
      changes.propertyId = propertyId;
      log.push({ type: 'linked', fromValue: r.propertyRef, toValue: ref, reason: 'Property' });
      rerank = true;
    }
    if (tenantId !== r.tenantId) {
      const name = tenantId ? (tenant ?? repos.tenants.get(tenantId)).fullName : null;
      changes.tenantId = tenantId;
      log.push({ type: 'linked', fromValue: r.tenantName, toValue: name, reason: 'Tenant' });
      rerank = true;
    }

    if ('category' in patch && patch.category !== r.category) {
      changes.category = patch.category;
      changes.categorySource = 'staff';
      log.push({ type: 'classified', fromValue: r.category, toValue: patch.category, reason: 'Category changed by staff' });
      rerank = true;
    }

    if ('rememberSender' in patch) {
      if (!r.sender || repos.tenants.findByContact(r.sender)) throw badRequest('This sender can\'t be remembered', 'rememberSender');
      if (patch.rememberSender && !propertyId) throw badRequest('Choose a property first', 'propertyId');
      const before = repos.knownSenders.propertyOf(r.sender);
      if (patch.rememberSender ? before !== propertyId : before) {
        log.push({ type: 'linked', fromValue: r.sender, toValue: patch.rememberSender ? (property ?? repos.properties.get(propertyId)).ref : null, reason: 'Sender' });
      }
    }

    if (!Object.keys(changes).length && !log.length) return get(id, actor);
    // Someone who starts the work or sets the category has read the message.
    if (changes.status === 'in_progress' || changes.category) changes.needsCheck = null;
    if ('propertyId' in changes) notWhileDeciding(r, 'changing the property');
    if ('category' in changes) notWhileDeciding(r, 'changing the category');

    if (rerank) {
      const t = triage.rank({
        text: r.rawText, category: changes.category ?? r.category,
        propertyId, tenantId, receivedAt: r.receivedAt, excludeId: r.id,
      });
      changes.baseScore = t.baseScore;
      changes.reasons = t.reasons;
      if (r.levelSource === 'score' && t.level !== r.level) {
        changes.level = t.level;
        changes.checkedBy = null;
        log.push({ type: 'level_changed', fromValue: r.level, toValue: t.level, reason: `Re-ranked: base score ${t.baseScore}` });
      }
    }

    tx(db, () => {
      if (Object.keys(changes).length) repos.requests.update(id, changes);
      if (changes.propertyId) field.follow(id, changes.propertyId, actor);
      if (patch.rememberSender) repos.knownSenders.remember(r.sender, propertyId);
      else if (patch.rememberSender === false) repos.knownSenders.forget(r.sender);
      for (const entry of log) repos.activity.insert({ requestId: id, actorId: actor.id, createdAt: nowIso, ...entry });
      // Working together once is enough to know each other: the vendor stays attached to the property.
      const vendorId = 'contractorId' in changes ? changes.contractorId : r.contractorId;
      if (vendorId && propertyId && ('contractorId' in changes || 'propertyId' in changes)) properties.attachVendor(propertyId, vendorId, actor);
    });
    return get(id, actor);
  }

  /** Staff change the level by hand, with a required reason (FR-9). */
  function changeLevel(id, { level, reason }, actor) {
    const r = mustGet(id);
    if (r.status === 'closed') throw conflict('This request is closed and can no longer be changed');
    if (level === r.level) throw badRequest(`This request is already ${LEVEL_LABEL[level]}`, 'level');
    const nowIso = clock.now().toISOString();
    tx(db, () => {
      repos.requests.update(id, { level, levelSource: 'staff', levelReason: reason, needsCheck: null, checkedBy: actor.id });
      repos.activity.insert({
        requestId: id, actorId: actor.id, type: 'level_changed',
        fromValue: r.level, toValue: level, reason, createdAt: nowIso,
      });
    });
    return get(id, actor);
  }

  /** Staff read an unsure message and agree with its priority. */
  function confirmLevel(id, actor) {
    const r = mustGet(id);
    if (r.status === 'closed') throw conflict('This request is closed and can no longer be changed');
    if (!r.needsCheck) throw conflict('This priority was already checked');
    tx(db, () => {
      repos.requests.update(id, { needsCheck: null, checkedBy: actor.id });
      repos.activity.insert({ requestId: id, actorId: actor.id, type: 'level_checked', toValue: r.level, createdAt: clock.now().toISOString() });
    });
    return get(id, actor);
  }

  /** Joins a duplicate into the open request it repeats. The original keeps the higher priority. */
  function merge(id, actor) {
    const dup = mustGet(id);
    if (dup.status === 'closed') throw conflict('This request is closed and can no longer be changed');
    if (!dup.duplicateOf) throw badRequest('This request is not marked as a possible duplicate');
    notWhileDeciding(dup, 'merging');
    const original = mustGet(dup.duplicateOf);
    // It changes the original too. Not saying "does not exist": the banner already named it to the lead.
    if (access.access(actor, original) !== 'change') throw forbidden('Only the team lead can merge into a colleague\'s request');
    if (original.status === 'closed') throw conflict(`Request #${original.id} is already done, so this one stays open on its own`);

    const nowIso = clock.now().toISOString();
    const raise = LEVELS.indexOf(dup.level) < LEVELS.indexOf(original.level);
    tx(db, () => {
      repos.requests.repoint(dup.id, original.id, nowIso);
      repos.visits.repoint(dup.id, original.id);
      repos.requests.update(dup.id, { status: 'closed', closedAt: nowIso, mergedInto: original.id, mergedAt: nowIso, duplicateOf: null, holdReason: null, heldAt: null });
      repos.activity.insert({ requestId: dup.id, actorId: actor.id, type: 'merged', toValue: String(original.id), createdAt: nowIso });
      repos.activity.insert({ requestId: original.id, actorId: actor.id, type: 'merged', fromValue: String(dup.id), createdAt: nowIso });
      if (raise) {
        repos.requests.update(original.id, {
          level: dup.level, levelSource: dup.levelSource, aiConfidence: dup.aiConfidence, checkedBy: dup.checkedBy, safetyHazard: dup.safetyHazard ?? original.safetyHazard,
          levelReason: `Raised by a second report (#${dup.id}): ${dup.levelReason ?? dup.reasons[0].text}`,
        });
        repos.activity.insert({
          requestId: original.id, actorId: actor.id, type: 'level_changed', fromValue: original.level, toValue: dup.level,
          reason: `Raised by the merged request #${dup.id}`, createdAt: nowIso,
        });
      }
    });
    return get(original.id, actor);
  }

  function notDuplicate(id, actor) {
    const r = mustGet(id);
    if (!r.duplicateOf) throw badRequest('This request is not marked as a possible duplicate');
    tx(db, () => {
      repos.requests.update(id, { duplicateOf: null });
      repos.activity.insert({ requestId: id, actorId: actor.id, type: 'duplicate_dismissed', toValue: String(r.duplicateOf), createdAt: clock.now().toISOString() });
    });
    return get(id, actor);
  }

  /** The property, tenant or vendor on the request that a note is about. Invoicing means the property's. */
  function learnedAbout(r, type) {
    if (!r.propertyId) throw badRequest('Link a property to the request first', 'learned');
    if (type === 'tenant' && !r.tenantId) throw badRequest('This request has no tenant to write about', 'learned');
    if (type === 'vendor' && !r.contractorId) throw badRequest('Choose a vendor on the request first', 'learned');
    return type === 'tenant' ? { tenantId: r.tenantId } : type === 'vendor' ? { vendorId: r.contractorId } : { propertyId: r.propertyId };
  }

  /**
   * Done: records what was done, replies to everyone who reported it and emails the reviewer.
   * @param {{note: string, replies?: Record<string, string>, learned?: {type: string, body: string}|null}} input
   *   replies: edited text by request id. learned: what the next person should know, saved as a note.
   */
  function close(id, { note, replies = {}, learned = null }, actor) {
    const r = mustGet(id);
    if (r.status === 'closed') throw conflict('This request is already closed');
    notWhileDeciding(r, 'marking it as done');
    const subject = learned && learnedAbout(r, learned.type);
    const toSend = replyDrafts(r).map((d) => ({ ...d, text: replies[d.requestId] ?? d.text }));
    const nowIso = clock.now().toISOString();

    tx(db, () => {
      repos.requests.update(id, {
        status: 'closed', closedAt: nowIso, resolutionNote: note, respondedAt: r.respondedAt ?? nowIso, holdReason: null, heldAt: null,
      });
      repos.activity.insert({ requestId: id, actorId: actor.id, type: 'closed', fromValue: r.status, toValue: 'closed', reason: note, createdAt: nowIso });
      if (learned) notes.add({ ...learned, ...subject, sourceRequestId: id }, actor);
      for (const m of toSend) {
        outbox.add({ requestId: id, kind: 'reply', channel: m.channel, recipient: m.to, subject: m.channel === 'email' ? m.subject : null, body: m.text });
        repos.activity.insert({ requestId: id, actorId: null, type: 'replied', toValue: m.name ?? m.to, reason: CHANNEL_LABEL[m.channel], createdAt: nowIso });
      }
      outbox.toReviewer({
        requestId: id, kind: 'done', subject: `Request #${id} is done`,
        body: [
          `Request #${id} is done.`,
          '',
          `Problem: ${r.summary}`,
          `Property: ${r.propertyRef ? `${r.propertyRef}, ${r.propertyAddress}` : 'Not matched to a property'}`,
          `Finished by: ${actor.name}`,
          `What was done: ${note}`,
          '',
          ...(toSend.length
            ? toSend.flatMap((m) => [`Reply to ${m.name ?? m.to} by ${CHANNEL_LABEL[m.channel]}:`, m.text, ''])
            : ['No automatic reply: the request came in by phone or in person.']),
        ].join('\n').trimEnd(),
      });
    });
    return get(id, actor);
  }

  return { list, get, update, changeLevel, confirmLevel, merge, notDuplicate, close };
}
