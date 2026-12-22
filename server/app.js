// HTTP layer on node:http: routes check input, identify the acting staff member,
// call one service function and return JSON. No business rules live here.
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRepos } from './db/repos.js';
import { seed } from './db/seed.js';
import { makeTriage } from './services/triage.js';
import { makeIntake } from './services/intake.js';
import { makeRequests } from './services/requests.js';
import { FACTS, makeProperties } from './services/properties.js';
import { makeVendors } from './services/vendors.js';
import { makeNotes } from './services/notes.js';
import { makeDecisions } from './services/decisions.js';
import { makeHandover } from './services/handover.js';
import { makeModes } from './services/modes.js';
import { makeSeasons } from './services/seasons.js';
import { makeField } from './services/field.js';
import { makeAway } from './services/away.js';
import { makeAlerts } from './services/alerts.js';
import { makeOutbox } from './services/outbox.js';
import { makeClock } from './services/clock.js';
import { makeAuth, SESSION_HOURS } from './services/auth.js';
import { makeAccess } from './services/access.js';
import { AppError, badRequest, forbidden, unauthorized, notFound } from './services/errors.js';
import { LEVELS } from './domain/weights.js';
import { isCategory, CATEGORIES } from './domain/categories.js';
import { ACTIONS, MAX_CENTS, TYPES as DECISION_TYPES } from './domain/decisions.js';
import { SAMPLE_MESSAGES } from './providers/messaging/sample-messages.js';

export const CHANNELS = ['phone', 'whatsapp', 'email', 'in_person'];
const STATUSES = ['new', 'in_progress', 'waiting', 'closed'];
const HOLD_REASONS = ['contractor', 'tenant', 'other'];
const NOTE_TYPES = ['property', 'tenant', 'vendor', 'invoicing'];
const SKIP_HOURS = [1, 24];
const MAX_BODY = 1_000_000;
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

// ---------- Validators ----------
function text(v, field, { min = 1, max = 4000, label = field } = {}) {
  if (typeof v !== 'string' || v.trim().length < min) {
    throw badRequest(min > 1 ? `${label} must be at least ${min} characters` : `${label} is required`, field);
  }
  if (v.length > max) throw badRequest(`${label} must be at most ${max} characters`, field);
  return v.trim();
}
function oneOf(v, allowed, field, label = field) {
  if (!allowed.includes(v)) throw badRequest(`${label} must be one of: ${allowed.join(', ')}`, field);
  return v;
}
function id(v, field, { nullable = true } = {}) {
  if (v === undefined || (v === null && nullable)) return v ?? null;
  if (!Number.isInteger(v) || v < 1) throw badRequest(`${field} must be a positive whole number`, field);
  return v;
}

const optional = (v, field, label, max = 1000) => text(v ?? '', field, { min: 0, max, label }) || null;
function propertyInput(b) {
  if (!Array.isArray(b.tenants) || b.tenants.length > 10) throw badRequest('Send up to 10 tenants', 'tenants');
  if (!Array.isArray(b.vendorIds)) throw badRequest('Send the vendors', 'vendorIds');
  return {
    ref: text(b.ref, 'ref', { max: 20, label: 'The reference' }).toUpperCase(),
    address: text(b.address, 'address', { max: 200, label: 'The address' }),
    city: text(b.city, 'city', { max: 80, label: 'The city' }),
    country: oneOf(b.country, ['PT', 'ES'], 'country', 'The country'),
    mainStaffId: id(b.mainStaffId, 'mainStaffId'), backupStaffId: id(b.backupStaffId, 'backupStaffId'),
    ...Object.fromEntries(Object.entries(FACTS).map(([k, label]) => [k, optional(b[k], k, label)])),
    tenants: b.tenants.map((t, i) => ({
      fullName: text(t?.fullName, `tenants.${i}.fullName`, { max: 120, label: 'The name' }),
      phone: optional(t.phone, `tenants.${i}.phone`, 'The phone number', 30),
      email: optional(t.email, `tenants.${i}.email`, 'The email', 200),
      language: oneOf(t.language, ['en', 'pt', 'es'], `tenants.${i}.language`, 'The language'),
      priority: t.priority === true,
      priorityReason: optional(t.priorityReason, `tenants.${i}.priorityReason`, 'The reason', 200),
    })),
    vendorIds: [...new Set(b.vendorIds.map((v) => id(v, 'vendorIds', { nullable: false })))],
    note: optional(b.note, 'note', 'A note'), invoicing: optional(b.invoicing, 'invoicing', 'An invoicing exception'),
  };
}

/** What a note says and what kind it is. Who or what it is about comes separately. */
const noteInput = (n) => ({
  type: oneOf(n.type, NOTE_TYPES, 'type', 'What the note is about'),
  body: text(n.body, 'body', { min: 3, max: 1000, label: 'A note' }),
});

/** Whole cents, or null when left out. */
function cents(v, field) {
  if (v === undefined || v === null) return null;
  if (!Number.isInteger(v) || v < 1 || v > MAX_CENTS) throw badRequest('Enter an amount between €0.01 and €1,000,000', field);
  return v;
}
const ruleMode = (r) => (r.mode == null ? null : oneOf(r.mode, ['peak'], 'mode', 'Mode'));
const ruleInput = (r) => {
  if (r === null || typeof r !== 'object') throw badRequest('A rule must be an object', 'rule');
  if (r.body != null) {
    return {
      body: text(r.body, 'body', { min: 10, max: 300, label: 'The rule' }).replace(/\s+/g, ' ').replace(/\.$/, ''), type: null, category: null, overCents: null,
      propertyId: id(r.propertyId, 'propertyId'), upToCents: cents(r.upToCents, 'upToCents'), action: oneOf(r.action, Object.keys(ACTIONS), 'action', 'What to do'), mode: ruleMode(r),
    };
  }
  if (r.category != null && !isCategory(r.category)) throw badRequest('That category does not exist', 'category');
  return {
    type: oneOf(r.type, Object.keys(DECISION_TYPES), 'type', 'Type'), propertyId: id(r.propertyId, 'propertyId'), category: r.category ?? null,
    overCents: cents(r.overCents, 'overCents'), upToCents: cents(r.upToCents, 'upToCents'), action: oneOf(r.action, Object.keys(ACTIONS), 'action', 'What to do'), mode: ruleMode(r),
  };
};

// ---------- Wiring ----------
/**
 * @param {{db: import('node:sqlite').DatabaseSync, llm: object, messaging: Record<string, object>, mail: object,
 *          config: {demoMode: boolean, llmTimeoutMs: number, reviewerEmail: string, loginPassword?: string},
 *          now?: () => Date}} deps
 * @returns {((req, res) => Promise<void>) & {tick: () => Promise<void>}} tick: check limits and send waiting messages
 */
export function createApp({ db, llm, messaging, mail, config, now = () => new Date() }) {
  const repos = makeRepos(db);
  const clock = makeClock({ repos, base: now });
  const outbox = makeOutbox({ repos, messaging, mail, config, clock });
  const away = makeAway({ repos, clock });
  const access = makeAccess({ away });
  const alerts = makeAlerts({ db, repos, outbox, clock, away, access });
  const triage = makeTriage({ repos, llm, llmTimeoutMs: config.llmTimeoutMs });
  const intake = makeIntake({ db, repos, triage, clock, away });
  const seasons = makeSeasons({ db, repos, clock });
  const properties = makeProperties({ db, repos, clock, access, seasons });
  const notes = makeNotes({ repos, clock });
  const handover = makeHandover({ db, repos, clock, seasons });
  const vendors = makeVendors({ repos });
  const modes = makeModes({ repos, clock, seasons });
  const decisions = makeDecisions({ db, repos, clock, properties, away, modes, llm, llmTimeoutMs: config.llmTimeoutMs });
  const field = makeField({ db, repos, clock, access, decisions });
  const requests = makeRequests({ db, repos, triage, outbox, clock, properties, notes, decisions, away, access, field });
  const auth = makeAuth({ repos, password: config.loginPassword ?? 'demo', active: seasons.active });

  /** Runs after every change and every 30 seconds. Never fails the request that caused it. */
  function tick() {
    try { seasons.returnEnded(); } catch (err) { console.error('Returning seasonal work failed:', err); }
    try { alerts.check(); } catch (err) { console.error('Alert check failed:', err); }
    return outbox.flush();
  }

  const routes = [];
  const on = (method, path, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
    routes.push({ method, re, keys, handler, ...opts });
  };
  const reqId = (p) => id(Number(p.id), 'id', { nullable: false });

  // { open: true }: no need to be signed in. Every other route needs a person.
  on('GET', '/api/health', () => ({ ok: true }), { open: true });

  // ---------- Signing in ----------
  const COOKIE = 'session';
  // Secure behind HTTPS. The host's proxy says so; faking the header only hides the cookie from yourself on plain http.
  const cookie = (req, value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
  const publicStaff = (s) => ({ id: s.id, name: s.name, email: s.email, role: s.role });
  on('POST', '/api/login', ({ body, req }) => {
    const { token, staff } = auth.login(body.email, body.password);
    return { status: 200, body: publicStaff(staff), headers: { 'set-cookie': cookie(req, token, SESSION_HOURS * 3600) } };
  }, { open: true });
  on('POST', '/api/logout', ({ req }) => {
    auth.logout(tokenOf(req));
    return { status: 204, body: undefined, headers: { 'set-cookie': cookie(req, '', 0) } };
  }, { open: true });
  on('GET', '/api/me', ({ staff }) => publicStaff(staff), { field: true });

  /** Small enough to ask every second: open pages read everything again when `rev` changes, and reload when `build` does. */
  let rev = 0;
  on('GET', '/api/changes', () => ({ rev, build: statSync(join(DIST, 'index.html'), { throwIfNoEntry: false })?.mtimeMs ?? null }), { open: true });

  on('GET', '/api/status', ({ staff }) => ({
    now: clock.now().toISOString(),
    skippedMs: clock.offset(),
    openAlerts: alerts.openCount(staff),
    decisionsForMe: decisions.countFor(staff),
    ai: llm.name,
    mail: mail.name,
    reviewerEmail: config.reviewerEmail || null,
    demoMode: config.demoMode,
    mode: modes.current(),
  }));

  // ---------- Operating modes ----------
  on('GET', '/api/modes', () => modes.overview());
  on('POST', '/api/modes/periods', ({ body, staff }) => ({ status: 201, body: modes.addPeriod(body, staff) }));
  on('DELETE', '/api/modes/periods/:id', ({ params, staff }) => modes.removePeriod(reqId(params), staff));

  // ---------- The field team ----------
  on('GET', '/api/field', ({ query, staff }) => field.board(query.get('day') ?? field.today(), staff));
  on('POST', '/api/field/confirm', ({ body, staff }) => field.confirm(id(body.visitId, 'visitId', { nullable: false }), {
    toId: id(body.toId, 'toId', { nullable: false }), day: body.day == null ? null : text(body.day, 'day', { max: 10, label: 'The day' }),
    expect: text(body.expect, 'expect', { max: 10_000, label: 'The choice' }),
  }, staff));
  on('GET', '/api/visits/:id/choices', ({ params, staff }) => field.choicesFor(reqId(params), staff));
  on('GET', '/api/requests/:id/field-choices', ({ params, query }) => field.preview(reqId(params), {
    minutes: query.get('minutes') ? Number(query.get('minutes')) : undefined,
  }), { request: true });
  on('POST', '/api/requests/:id/visits', ({ params, body, staff }) => ({ status: 201, body: field.add(reqId(params), {
    day: body.day ?? undefined, minutes: body.minutes ?? undefined,
    choice: body.choice ? { toId: id(body.choice.toId, 'toId', { nullable: false }), day: body.choice.day == null ? null : text(body.choice.day, 'day', { max: 10, label: 'The day' }), expect: text(body.choice.expect, 'expect', { max: 10_000, label: 'The choice' }) } : null,
  }, staff) }), { request: true });
  on('PATCH', '/api/visits/:id', ({ params, body, staff }) => {
    const patch = {};
    if ('assigneeId' in body) patch.assigneeId = id(body.assigneeId, 'assigneeId');
    if ('dueAt' in body) patch.dueAt = body.dueAt;
    if ('day' in body) patch.day = text(body.day, 'day', { max: 10, label: 'The day' });
    if (body.reason != null) patch.reason = text(body.reason, 'reason', { min: 5, max: 300, label: 'A reason' });
    if (!['assigneeId', 'dueAt', 'day'].some((k) => k in patch)) throw badRequest('Send assigneeId, day or dueAt');
    return field.update(reqId(params), patch, staff);
  });
  on('POST', '/api/visits/:id/vendor', async ({ params, body, staff }) => field.toVendor(reqId(params), {
    vendorId: id(body.vendorId, 'vendorId', { nullable: false }), costCents: cents(body.costCents, 'costCents'),
  }, staff));
  on('POST', '/api/visits/:id/arrived', ({ params, staff }) => field.mark(reqId(params), 'arrived', staff), { field: true });
  on('POST', '/api/visits/:id/finished', ({ params, body, staff }) => field.mark(reqId(params), 'finished', staff, optional(body.note, 'note', 'A note', 500)), { field: true });
  // The field team's own page, and sending a visit back to the office.
  on('GET', '/api/my-visits', ({ staff }) => field.mine(staff), { field: true });
  on('POST', '/api/visits/:id/back', ({ params, body, staff }) => field.sendBack(reqId(params), {
    reason: text(body.reason, 'reason', { min: 5, max: 300, label: 'A reason' }),
  }, staff), { field: true });

  // Not people whose last day has passed: nothing can be given to them.
  on('GET', '/api/staff', () => away.staff().filter(seasons.active));
  on('PATCH', '/api/staff/:id', ({ params, body, staff }) => seasons.setLastDay(reqId(params), body.endsOn == null ? null : text(body.endsOn, 'endsOn', { max: 10, label: 'The last day' }), staff));
  on('GET', '/api/team', ({ staff }) => seasons.team(staff));
  on('POST', '/api/team', ({ body, staff }) => {
    const role = oneOf(body.role, ['coordinator', 'field'], 'role', 'The role');
    const field = role === 'field';
    return seasons.add({
      name: text(body.name, 'name', { min: 2, max: 80, label: 'A name' }), email: text(body.email, 'email', { max: 120, label: 'An email' }), role,
      skill: field ? oneOf(body.skill, ['maintenance', 'cleaning'], 'skill', 'The skill') : null,
      homeZone: field ? text(body.homeZone, 'homeZone', { max: 30, label: 'The area' }) : null,
      hoursPerDay: field ? oneOf(body.hoursPerDay, [4, 6, 8], 'hoursPerDay', 'Hours a day') : null,
      startsOn: body.startsOn ? text(body.startsOn, 'startsOn', { max: 10, label: 'The first day' }) : null,
      endsOn: body.endsOn ? text(body.endsOn, 'endsOn', { max: 10, label: 'The last day' }) : null,
    }, staff);
  });
  on('POST', '/api/staff/:id/away', ({ params, body, staff }) => away.set(reqId(params), {
    coverId: id(body.coverId, 'coverId'), backAt: text(body.backAt, 'backAt', { max: 30, label: 'The first day back' }),
  }, staff));
  on('DELETE', '/api/staff/:id/away', ({ params, staff }) => away.end(reqId(params), staff));
  // What changed while away, without a colleague's requests this person can't see.
  on('GET', '/api/missed', ({ staff }) => {
    const m = away.missed(staff);
    return m && { ...m, changes: m.changes.filter((c) => access.access(staff, repos.requests.get(c.request.id)) !== 'none') };
  });
  on('POST', '/api/missed/seen', ({ staff }) => away.seen(staff));

  /** Choices for the forms. */
  on('GET', '/api/options', () => ({
    properties: repos.properties.list(),
    tenants: repos.tenants.list(),
    contractors: repos.contractors.list(),
    categories: Object.entries(CATEGORIES).map(([key, c]) => ({ key, label: c.label })),
  }));

  on('GET', '/api/alerts', ({ staff }) => alerts.list(staff));
  on('POST', '/api/alerts/clear', ({ body, staff }) => {
    if (!Array.isArray(body.ids)) throw badRequest('Send the alerts to clear', 'ids');
    return alerts.clear(body.ids, staff);
  });
  // Messages and the team log about requests this person works on. Messages about no request stay.
  const theirs = (staff, requestId) => !requestId || access.access(staff, repos.requests.get(requestId)) === 'change';
  on('GET', '/api/outbox', ({ staff }) => outbox.list().filter((m) => theirs(staff, m.requestId)));
  // ponytail: reads 300 to find 30 of this person's. Filter in SQL once the log is large.
  on('GET', '/api/activity', ({ staff }) => repos.activity.recent(300).filter((a) => access.access(staff, a) === 'change').slice(0, 30));

  on('GET', '/api/requests', ({ query, staff }) => requests.list({
    status: oneOf(query.get('status') ?? 'open', ['open', 'closed', 'all'], 'status'),
    assignee: query.get('assignee') ?? undefined,
    overdue: query.get('overdue') === '1',
  }, staff));

  on('POST', '/api/requests', async ({ body, staff }) => {
    const { requestId: newId } = await intake.create({
      text: text(body.text, 'text', { label: 'A description of the problem' }),
      channel: oneOf(body.channel, CHANNELS, 'channel', 'Channel'),
      propertyId: id(body.propertyId, 'propertyId'),
      tenantId: id(body.tenantId, 'tenantId'),
    }, staff);
    // It may have gone to a colleague who is away and covered by someone else: say it was saved, show no more.
    const saved = repos.requests.get(newId);
    if (access.access(staff, saved) === 'none') return { status: 201, body: { id: newId, hidden: true, assignee: { id: saved.assigneeId, name: saved.assigneeName } } };
    return { status: 201, body: requests.get(newId, staff) };
  });

  on('GET', '/api/requests/:id', ({ params, staff }) => requests.get(reqId(params), staff));

  on('PATCH', '/api/requests/:id', ({ params, body, staff }) => {
    const allowed = ['status', 'holdReason', 'assigneeId', 'contractorId', 'propertyId', 'tenantId', 'category', 'rememberSender'];
    const patch = {};
    for (const k of allowed) if (k in body) patch[k] = body[k];
    if (!Object.keys(patch).length) throw badRequest(`Send at least one of: ${allowed.join(', ')}`);
    if ('status' in patch) oneOf(patch.status, STATUSES, 'status', 'Status');
    if ('holdReason' in patch) oneOf(patch.holdReason, HOLD_REASONS, 'holdReason', 'Hold reason');
    if ('category' in patch && !isCategory(patch.category)) throw badRequest('That category does not exist', 'category');
    if ('rememberSender' in patch) oneOf(patch.rememberSender, [true, false], 'rememberSender');
    for (const k of ['assigneeId', 'contractorId', 'propertyId', 'tenantId']) if (k in patch) id(patch[k], k);
    return requests.update(reqId(params), patch, staff);
  }, { request: true });

  on('POST', '/api/requests/:id/level', ({ params, body, staff }) => requests.changeLevel(reqId(params), {
    level: oneOf(body.level, LEVELS, 'level', 'Level'),
    reason: text(body.reason, 'reason', { min: 5, max: 500, label: 'A reason for changing the level' }),
  }, staff), { request: true });

  on('POST', '/api/requests/:id/checked', ({ params, staff }) => requests.confirmLevel(reqId(params), staff), { request: true });
  on('POST', '/api/requests/:id/merge', ({ params, staff }) => requests.merge(reqId(params), staff), { request: true });
  on('POST', '/api/requests/:id/not-duplicate', ({ params, staff }) => requests.notDuplicate(reqId(params), staff), { request: true });

  on('POST', '/api/requests/:id/close', ({ params, body, staff }) => {
    const edited = body.replies ?? {};
    if (typeof edited !== 'object' || Array.isArray(edited)) throw badRequest('replies must be an object', 'replies');
    const replies = Object.fromEntries(Object.entries(edited)
      .map(([k, v]) => [k, text(v, 'replies', { max: 2000, label: 'The reply' })]));
    return requests.close(reqId(params), {
      note: text(body.note, 'note', { min: 3, max: 1000, label: 'A note on what was done' }), replies,
      learned: body.learned ? noteInput(body.learned) : null,
    }, staff);
  }, { request: true });

  // ---------- Decisions and the rules for them ----------
  on('GET', '/api/decisions', ({ staff }) => decisions.list(staff));
  on('POST', '/api/requests/:id/decisions', async ({ params, body, staff }) => ({
    status: 201,
    body: await decisions.ask(reqId(params), {
      type: oneOf(body.type, Object.keys(DECISION_TYPES), 'type', 'Type'),
      question: text(body.question, 'question', { min: 3, max: 1000, label: 'What you need decided' }),
      costCents: cents(body.costCents, 'costCents'),
    }, staff),
  }), { request: true });
  on('POST', '/api/decisions/:id/answer', ({ params, body, staff }) => decisions.answer(reqId(params), {
    answer: oneOf(body.answer, ['approved', 'declined'], 'answer', 'The answer'),
    reason: text(body.reason, 'reason', { min: 3, max: 1000, label: 'A reason' }),
    rule: body.rule ? ruleInput(body.rule) : null,
  }, staff));
  // Like any change to the request: not once the lead has given it to someone else.
  const onTheirRequest = (staff, decisionId) => access.mustChange(staff, repos.requests.get(repos.decisions.get(decisionId)?.requestId));
  on('POST', '/api/decisions/:id/withdraw', ({ params, staff }) => (onTheirRequest(staff, reqId(params)), decisions.withdraw(reqId(params), staff)));
  on('POST', '/api/decisions/:id/reopen', ({ params, staff }) => (onTheirRequest(staff, reqId(params)), decisions.reopen(reqId(params), staff)));
  on('POST', '/api/decisions/:id/example', ({ params, body, staff }) => decisions.setExample(reqId(params), body.use === true, staff));
  on('GET', '/api/rules', () => decisions.rules());
  on('POST', '/api/rules', ({ body, staff }) => ({ status: 201, body: decisions.addRule(ruleInput(body), staff) }));
  on('DELETE', '/api/rules/:id', ({ params, staff }) => decisions.removeRule(reqId(params), staff));

  // ---------- What the firm knows ----------
  on('GET', '/api/properties', () => properties.list());
  on('POST', '/api/properties', ({ body, staff }) => ({ status: 201, body: properties.create(propertyInput(body), staff) }));
  on('GET', '/api/properties/:id', ({ params, staff }) => properties.get(reqId(params), staff));
  on('POST', '/api/properties/:id/uses', ({ params, body, staff }) => ({ status: 201, body: properties.addUse(reqId(params), {
    use: body.use, startsOn: body.startsOn, endsOn: body.endsOn ?? null,
  }, staff) }));
  on('PATCH', '/api/properties/:id', ({ params, body, staff }) => {
    const patch = {};
    for (const k of ['mainStaffId', 'backupStaffId']) if (k in body) patch[k] = id(body[k], k);
    for (const k of Object.keys(FACTS)) if (k in body) patch[k] = text(body[k] ?? '', k, { min: 0, max: 1000, label: FACTS[k] }) || null;
    if ('importance' in body) patch.importance = oneOf(body.importance, ['standard', 'key'], 'importance', 'The importance');
    if (!Object.keys(patch).length) throw badRequest('Send something to change');
    return properties.update(reqId(params), patch, staff);
  });
  on('POST', '/api/properties/:id/vendors', ({ params, body, staff }) =>
    properties.attach(reqId(params), id(body.vendorId, 'vendorId', { nullable: false }), staff));
  on('DELETE', '/api/properties/:id/vendors/:vendorId', ({ params, staff }) =>
    properties.detach(reqId(params), id(Number(params.vendorId), 'vendorId', { nullable: false }), staff));

  on('POST', '/api/handover', ({ body, staff }) => handover({
    fromId: id(body.fromId, 'fromId'), toId: id(body.toId, 'toId'), requests: body.requests === true, properties: body.properties === true,
  }, staff));

  on('POST', '/api/notes', ({ body, staff }) => ({
    status: 201,
    body: notes.add({
      ...noteInput(body), propertyId: id(body.propertyId, 'propertyId'), tenantId: id(body.tenantId, 'tenantId'), vendorId: id(body.vendorId, 'vendorId'),
    }, staff),
  }));
  on('DELETE', '/api/notes/:id', ({ params, staff }) => notes.remove(reqId(params), staff));

  const vendorInput = (body) => ({
    name: text(body.name, 'name', { max: 100, label: 'A name' }),
    trade: oneOf(body.trade, Object.keys(CATEGORIES), 'trade', 'Trade'),
    cities: text(body.cities, 'cities', { max: 200, label: 'At least one city' }),
    phone: text(body.phone ?? '', 'phone', { min: 0, max: 50, label: 'The phone number' }) || null,
    email: text(body.email ?? '', 'email', { min: 0, max: 200, label: 'The email' }) || null,
  });
  on('POST', '/api/vendors', ({ body }) => ({ status: 201, body: vendors.add(vendorInput(body)) }));
  on('PATCH', '/api/vendors/:id', ({ params, body }) => {
    const vendorId = reqId(params);
    return vendors.update(vendorId, vendorInput({ ...vendors.get(vendorId), ...body }));
  });
  on('GET', '/api/vendors', () => vendors.list());
  on('GET', '/api/vendors/:id', ({ params }) => vendors.get(reqId(params)));

  // Webhook: real channels cannot sign in. Each channel checks its own signature instead.
  on('POST', '/api/inbound/:channel', async ({ params, req, body, rawBody }) => {
    const channel = Object.hasOwn(messaging, params.channel) ? messaging[params.channel] : null;
    if (!channel) throw notFound(`No channel called "${params.channel}"`);
    if (!channel.verify(req, rawBody)) throw unauthorized('Webhook signature check failed');
    let messages;
    try {
      messages = channel.parseInbound(body);
    } catch (err) {
      if (err.code !== 'invalid_payload') throw err;
      throw badRequest(err.message);
    }
    const results = [];
    for (const msg of messages) results.push(await intake.createFromMessage(msg));
    // Always 200, also for a repeat: an error would make the sender try again.
    return { results };
  }, { open: true, webhook: true });

  if (config.demoMode) {
    on('GET', '/api/demo/messages', () => SAMPLE_MESSAGES);
    on('POST', '/api/demo/reset', async () => { await seed(db, now()); });
    on('POST', '/api/demo/skip', ({ body }) => {
      clock.skip(oneOf(body.hours, SKIP_HOURS, 'hours') * 3600_000);
    });
  }

  // ---------- Request handling ----------
  async function readBody(req) {
    let size = 0;
    const chunks = [];
    // destroyOnReturn: stopping early must not cut the connection before the answer is sent.
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      size += c.length;
      if (size > MAX_BODY) throw badRequest('Request body is too large');
      chunks.push(c);
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) return { raw, body: {} };
    try {
      const body = JSON.parse(raw);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error();
      return { raw, body };
    } catch {
      throw badRequest('The request body must be a JSON object');
    }
  }

  function tokenOf(req) {
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return v.join('=');
    }
    return null;
  }

  /** The signed-in person. */
  function currentStaff(req) {
    const staff = auth.staffFor(tokenOf(req));
    if (!staff) throw unauthorized('Sign in to continue');
    return staff;
  }

  const send = (res, status, body, headers = {}) => {
    if (body === undefined) { res.writeHead(status === 200 ? 204 : status, headers).end(); return; }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(body));
  };

  /** The built React app. */
  function servePage(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let file;
    try {
      file = normalize(join(DIST, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
      if (!file.startsWith(DIST.endsWith(sep) ? DIST : DIST + sep) || !statSync(file).isFile()) throw new Error();
    } catch {
      const missing = pathname === '/' ? 'The page is not built yet. Run: npm start' : 'Not found';
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(missing);
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    createReadStream(file).pipe(res);
  }

  async function handle(req, res) {
    try {
      let url;
      try {
        url = new URL(req.url, 'http://localhost');
        decodeURIComponent(url.pathname);
      } catch { throw badRequest('That address is not valid'); }
      if (!url.pathname.startsWith('/api/')) {
        servePage(req, res, url.pathname);
        return;
      }
      let match;
      const route = routes.find((r) => r.method === req.method && (match = r.re.exec(url.pathname)));
      if (!route) throw notFound('No such endpoint');
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      // Open routes need nobody, so the once-a-second poll costs no database work.
      const staff = route.open ? null : currentStaff(req);
      // The field team sees only their own visits: everything else is the office's.
      if (staff?.role === 'field' && !route.field) throw forbidden('This is for the office. Your visits are on your own page');
      // A form on another site (or another localhost port) can POST with the cookie but can't send JSON.
      // Only POST: a browser won't send PATCH or DELETE to another origin without this server's permission.
      // Webhooks are exempt: services call them, not browsers, and they check a signature instead.
      if (req.method === 'POST' && !route.webhook && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
        throw new AppError(415, 'unsupported', 'Send the request as JSON');
      }
      // Changing a request: only one the person may change. Merge also checks the original.
      if (route.request) access.mustChange(staff, repos.requests.get(reqId(params)));
      const { raw, body } = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : { raw: '', body: {} };
      const out = await route.handler({ params, query: url.searchParams, body, rawBody: raw, staff, req });
      if (req.method !== 'GET') {
        rev++;
        const sending = tick();
        if (mail.name === 'simulated') await sending; // a real mail server may be slow: don't make people wait
      }
      if (out && typeof out === 'object' && 'status' in out && 'body' in out) send(res, out.status, out.body, out.headers);
      else send(res, 200, out);
    } catch (err) {
      if (!req.complete) res.setHeader('connection', 'close'); // the rest of the body was not read
      if (err instanceof AppError) {
        send(res, err.status, { error: { code: err.code, message: err.message, ...(err.field && { field: err.field }) } });
      } else {
        console.error(err);
        send(res, 500, { error: { code: 'internal', message: "Couldn't save. Try again." } });
      }
    }
  }

  handle.tick = tick;
  return handle;
}
