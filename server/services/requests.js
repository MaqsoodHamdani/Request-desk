// The queue, request detail, and every change staff make to a request.
import { tx } from '../db/connection.js';
import { sortQueue, waitingPoints, waitingReason } from '../domain/queue.js';
import { dueAt, isOverdue } from '../domain/targets.js';
import { CATEGORIES } from '../domain/categories.js';
import { badRequest, notFound, forbidden, conflict } from './errors.js';

const LEVEL_LABEL = { emergency: 'Emergency', urgent: 'Urgent', normal: 'Normal', low: 'Low' };

export function makeRequests({ db, repos, triage, clock }) {
  /** One queue row: everything the list needs, so the queue is one call. */
  function toItem(r, now) {
    const open = r.status !== 'closed';
    const wp = open ? waitingPoints(r.receivedAt, now) : 0;
    const wait = open ? waitingReason(r.receivedAt, now) : null;
    return {
      id: r.id,
      summary: r.summary,
      level: r.level,
      levelSource: r.levelSource,
      safetyHazard: r.safetyHazard,
      category: r.category,
      categoryLabel: CATEGORIES[r.category]?.label ?? r.category,
      categorySource: r.categorySource,
      reasons: wait ? [...r.reasons, wait] : r.reasons,
      baseScore: r.baseScore,
      waitingPoints: wp,
      totalScore: r.baseScore + wp,
      status: r.status,
      channel: r.channel,
      sender: r.sender,
      property: r.propertyId ? { id: r.propertyId, ref: r.propertyRef, city: r.propertyCity, country: r.propertyCountry } : null,
      tenant: r.tenantId ? { id: r.tenantId, fullName: r.tenantName } : null,
      assignee: r.assigneeId ? { id: r.assigneeId, name: r.assigneeName } : null,
      receivedAt: r.receivedAt,
      respondedAt: r.respondedAt,
      dueAt: dueAt(r.level, r.receivedAt, r.propertyCountry),
      overdue: isOverdue({ ...r, country: r.propertyCountry }, now),
      closedAt: r.closedAt,
      triageNote: r.triageNote,
    };
  }

  function mustGet(id) {
    const r = repos.requests.get(id);
    if (!r) throw notFound('That request does not exist');
    return r;
  }

  /** @param {{status?: 'open'|'closed'|'all', assignee?: string, overdue?: boolean}} filters */
  function list({ status = 'open', assignee, overdue = false } = {}) {
    const now = clock();
    const openItems = sortQueue(repos.requests.list('open'), now).map((r) => toItem(r, now));
    const closedItems = status === 'open' ? [] : repos.requests.list('closed')
      .sort((a, b) => b.closedAt.localeCompare(a.closedAt))
      .map((r) => toItem(r, now));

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
      },
    };
  }

  /** Request detail: the queue row plus full text and activity. Context arrives in M4. */
  function get(id) {
    const r = mustGet(id);
    return {
      ...toItem(r, clock()),
      rawText: r.rawText,
      contractor: r.contractorId ? { id: r.contractorId, name: r.contractorName } : null,
      resolutionNote: r.resolutionNote,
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

    if ('status' in patch && patch.status !== r.status) {
      if (patch.status === 'closed') throw badRequest('Use Close to close a request, so the resolution is recorded', 'status');
      changes.status = patch.status;
      log.push({ type: 'status_changed', fromValue: r.status, toValue: patch.status });
    }

    if ('assigneeId' in patch && patch.assigneeId !== r.assigneeId) {
      const to = patch.assigneeId === null ? null : repos.staff.get(patch.assigneeId);
      if (patch.assigneeId !== null && !to) throw badRequest('That staff member does not exist', 'assigneeId');
      // T6: anyone can take unassigned work or move their own; only a lead moves someone else's.
      if (r.assigneeId && r.assigneeId !== actor.id && actor.role !== 'lead') {
        throw forbidden(`Only a lead can reassign a request that belongs to ${r.assigneeName}`);
      }
      changes.assigneeId = patch.assigneeId;
      log.push({ type: 'assigned', fromValue: r.assigneeName, toValue: to?.name ?? null });
    }

    if ('contractorId' in patch && patch.contractorId !== r.contractorId) {
      const to = patch.contractorId === null ? null : repos.contractors.get(patch.contractorId);
      if (patch.contractorId !== null && !to) throw badRequest('That contractor does not exist', 'contractorId');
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

    if (!Object.keys(changes).length) return get(id);

    // T1: the first assignment, or the first move out of New, stops the overdue clock.
    const nowIso = clock().toISOString();
    if (!r.respondedAt && (changes.assigneeId || (changes.status && changes.status !== 'new'))) {
      changes.respondedAt = nowIso;
    }

    if (rerank) {
      const t = triage.rank({
        text: r.rawText, category: changes.category ?? r.category,
        propertyId, tenantId, receivedAt: r.receivedAt, excludeId: r.id,
      });
      changes.baseScore = t.baseScore;
      changes.reasons = t.reasons;
      if (r.levelSource === 'score' && t.level !== r.level) {
        changes.level = t.level;
        log.push({ type: 'level_changed', fromValue: r.level, toValue: t.level, reason: `Re-ranked: base score ${t.baseScore}` });
      }
    }

    tx(db, () => {
      repos.requests.update(id, changes);
      for (const entry of log) repos.activity.insert({ requestId: id, actorId: actor.id, createdAt: nowIso, ...entry });
    });
    return get(id);
  }

  /** Staff change the level by hand, with a required reason (FR-9). */
  function changeLevel(id, { level, reason }, actor) {
    const r = mustGet(id);
    if (r.status === 'closed') throw conflict('This request is closed and can no longer be changed');
    if (level === r.level) throw badRequest(`This request is already ${LEVEL_LABEL[level]}`, 'level');
    const nowIso = clock().toISOString();
    tx(db, () => {
      repos.requests.update(id, { level, levelSource: 'staff' });
      repos.activity.insert({
        requestId: id, actorId: actor.id, type: 'level_changed',
        fromValue: r.level, toValue: level, reason, createdAt: nowIso,
      });
    });
    return get(id);
  }

  return { list, get, update, changeLevel };
}
