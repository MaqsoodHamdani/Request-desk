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
import { makeAway } from './services/away.js';
import { makeAlerts } from './services/alerts.js';
import { makeOutbox } from './services/outbox.js';
import { makeClock } from './services/clock.js';
import { AppError, badRequest, unauthorized, notFound } from './services/errors.js';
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
const ruleInput = (r) => {
  if (r === null || typeof r !== 'object') throw badRequest('A rule must be an object', 'rule');
  if (r.body != null) {
    return {
      body: text(r.body, 'body', { min: 10, max: 300, label: 'The rule' }).replace(/\s+/g, ' ').replace(/\.$/, ''), type: null, category: null, overCents: null,
      propertyId: id(r.propertyId, 'propertyId'), upToCents: cents(r.upToCents, 'upToCents'), action: oneOf(r.action, Object.keys(ACTIONS), 'action', 'What to do'),
    };
  }
  if (r.category != null && !isCategory(r.category)) throw badRequest('That category does not exist', 'category');
  return {
    type: oneOf(r.type, Object.keys(DECISION_TYPES), 'type', 'Type'), propertyId: id(r.propertyId, 'propertyId'), category: r.category ?? null,
    overCents: cents(r.overCents, 'overCents'), upToCents: cents(r.upToCents, 'upToCents'), action: oneOf(r.action, Object.keys(ACTIONS), 'action', 'What to do'),
  };
};

// ---------- Wiring ----------
/**
 * @param {{db: import('node:sqlite').DatabaseSync, llm: object, messaging: Record<string, object>, mail: object,
 *          config: {demoMode: boolean, llmTimeoutMs: number, reviewerEmail: string},
 *          now?: () => Date}} deps
 * @returns {((req, res) => Promise<void>) & {tick: () => Promise<void>}} tick: check limits and send waiting messages
 */
export function createApp({ db, llm, messaging, mail, config, now = () => new Date() }) {
  const repos = makeRepos(db);
  const clock = makeClock({ repos, base: now });
  const outbox = makeOutbox({ repos, messaging, mail, config, clock });
  const away = makeAway({ repos, clock });
  const alerts = makeAlerts({ db, repos, outbox, clock, away });
  const triage = makeTriage({ repos, llm, llmTimeoutMs: config.llmTimeoutMs });
  const intake = makeIntake({ db, repos, triage, clock, away });
  const properties = makeProperties({ db, repos, clock });
  const notes = makeNotes({ repos, clock });
  const handover = makeHandover({ db, repos, clock });
  const vendors = makeVendors({ repos });
  const decisions = makeDecisions({ db, repos, clock, properties, away, llm, llmTimeoutMs: config.llmTimeoutMs });
  const requests = makeRequests({ db, repos, triage, outbox, clock, properties, notes, decisions, away });

  /** Runs after every change and every 30 seconds. Never fails the request that caused it. */
  function tick() {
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

  on('GET', '/api/health', () => ({ ok: true }));

  /** Small enough to ask every second: open pages read everything again when `rev` changes, and reload when `build` does. */
  let rev = 0;
  on('GET', '/api/changes', () => ({ rev, build: statSync(join(DIST, 'index.html'), { throwIfNoEntry: false })?.mtimeMs ?? null }));

  on('GET', '/api/status', ({ staff }) => ({
    now: clock.now().toISOString(),
    skippedMs: clock.offset(),
    openAlerts: alerts.openCount(),
    decisionsForMe: decisions.countFor(staff),
    ai: llm.name,
    mail: mail.name,
    reviewerEmail: config.reviewerEmail || null,
    demoMode: config.demoMode,
  }));

  on('GET', '/api/staff', () => away.staff());
  on('POST', '/api/staff/:id/away', ({ params, body, staff }) => away.set(reqId(params), {
    coverId: id(body.coverId, 'coverId'), backAt: text(body.backAt, 'backAt', { max: 30, label: 'The first day back' }),
  }, staff), { write: true });
  on('DELETE', '/api/staff/:id/away', ({ params, staff }) => away.end(reqId(params), staff), { write: true });
  on('GET', '/api/missed', ({ staff }) => away.missed(staff));
  on('POST', '/api/missed/seen', ({ staff }) => away.seen(staff), { write: true });

  /** Choices for the forms. */
  on('GET', '/api/options', () => ({
    properties: repos.properties.list(),
    tenants: repos.tenants.list(),
    contractors: repos.contractors.list(),
    categories: Object.entries(CATEGORIES).map(([key, c]) => ({ key, label: c.label })),
  }));

  on('GET', '/api/alerts', () => alerts.list());
  on('POST', '/api/alerts/clear', ({ body, staff }) => {
    if (!Array.isArray(body.ids)) throw badRequest('Send the alerts to clear', 'ids');
    return alerts.clear(body.ids, staff);
  }, { write: true });
  on('GET', '/api/outbox', () => outbox.list());
  on('GET', '/api/activity', () => repos.activity.recent(30));

  on('GET', '/api/requests', ({ query }) => requests.list({
    status: oneOf(query.get('status') ?? 'open', ['open', 'closed', 'all'], 'status'),
    assignee: query.get('assignee') ?? undefined,
    overdue: query.get('overdue') === '1',
  }));

  on('POST', '/api/requests', async ({ body, staff }) => {
    const { requestId: newId } = await intake.create({
      text: text(body.text, 'text', { label: 'A description of the problem' }),
      channel: oneOf(body.channel, CHANNELS, 'channel', 'Channel'),
      propertyId: id(body.propertyId, 'propertyId'),
      tenantId: id(body.tenantId, 'tenantId'),
    }, staff);
    return { status: 201, body: requests.get(newId) };
  }, { write: true });

  on('GET', '/api/requests/:id', ({ params }) => requests.get(reqId(params)));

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
  }, { write: true });

  on('POST', '/api/requests/:id/level', ({ params, body, staff }) => requests.changeLevel(reqId(params), {
    level: oneOf(body.level, LEVELS, 'level', 'Level'),
    reason: text(body.reason, 'reason', { min: 5, max: 500, label: 'A reason for changing the level' }),
  }, staff), { write: true });

  on('POST', '/api/requests/:id/checked', ({ params, staff }) => requests.confirmLevel(reqId(params), staff), { write: true });
  on('POST', '/api/requests/:id/merge', ({ params, staff }) => requests.merge(reqId(params), staff), { write: true });
  on('POST', '/api/requests/:id/not-duplicate', ({ params, staff }) => requests.notDuplicate(reqId(params), staff), { write: true });

  on('POST', '/api/requests/:id/close', ({ params, body, staff }) => {
    const edited = body.replies ?? {};
    if (typeof edited !== 'object' || Array.isArray(edited)) throw badRequest('replies must be an object', 'replies');
    const replies = Object.fromEntries(Object.entries(edited)
      .map(([k, v]) => [k, text(v, 'replies', { max: 2000, label: 'The reply' })]));
    return requests.close(reqId(params), {
      note: text(body.note, 'note', { min: 3, max: 1000, label: 'A note on what was done' }), replies,
      learned: body.learned ? noteInput(body.learned) : null,
    }, staff);
  }, { write: true });

  // ---------- Decisions and the rules for them ----------
  on('GET', '/api/decisions', () => decisions.list());
  on('POST', '/api/requests/:id/decisions', async ({ params, body, staff }) => ({
    status: 201,
    body: await decisions.ask(reqId(params), {
      type: oneOf(body.type, Object.keys(DECISION_TYPES), 'type', 'Type'),
      question: text(body.question, 'question', { min: 3, max: 1000, label: 'What you need decided' }),
      costCents: cents(body.costCents, 'costCents'),
    }, staff),
  }), { write: true });
  on('POST', '/api/decisions/:id/answer', ({ params, body, staff }) => decisions.answer(reqId(params), {
    answer: oneOf(body.answer, ['approved', 'declined'], 'answer', 'The answer'),
    reason: text(body.reason, 'reason', { min: 3, max: 1000, label: 'A reason' }),
    rule: body.rule ? ruleInput(body.rule) : null,
  }, staff), { write: true });
  on('POST', '/api/decisions/:id/withdraw', ({ params, staff }) => decisions.withdraw(reqId(params), staff), { write: true });
  on('POST', '/api/decisions/:id/reopen', ({ params, staff }) => decisions.reopen(reqId(params), staff), { write: true });
  on('POST', '/api/decisions/:id/example', ({ params, body, staff }) => decisions.setExample(reqId(params), body.use === true, staff), { write: true });
  on('GET', '/api/rules', () => decisions.rules());
  on('POST', '/api/rules', ({ body, staff }) => ({ status: 201, body: decisions.addRule(ruleInput(body), staff) }), { write: true });
  on('DELETE', '/api/rules/:id', ({ params, staff }) => decisions.removeRule(reqId(params), staff), { write: true });

  // ---------- What the firm knows ----------
  on('GET', '/api/properties', () => properties.list());
  on('GET', '/api/properties/:id', ({ params }) => properties.get(reqId(params)));
  on('PATCH', '/api/properties/:id', ({ params, body, staff }) => {
    const patch = {};
    for (const k of ['mainStaffId', 'backupStaffId']) if (k in body) patch[k] = id(body[k], k);
    for (const k of Object.keys(FACTS)) if (k in body) patch[k] = text(body[k] ?? '', k, { min: 0, max: 1000, label: FACTS[k] }) || null;
    if (!Object.keys(patch).length) throw badRequest('Send something to change');
    return properties.update(reqId(params), patch, staff);
  }, { write: true });
  on('POST', '/api/properties/:id/vendors', ({ params, body, staff }) =>
    properties.attach(reqId(params), id(body.vendorId, 'vendorId', { nullable: false }), staff), { write: true });
  on('DELETE', '/api/properties/:id/vendors/:vendorId', ({ params, staff }) =>
    properties.detach(reqId(params), id(Number(params.vendorId), 'vendorId', { nullable: false }), staff), { write: true });

  on('POST', '/api/handover', ({ body, staff }) => handover({
    fromId: id(body.fromId, 'fromId'), toId: id(body.toId, 'toId'), requests: body.requests === true, properties: body.properties === true,
  }, staff), { write: true });

  on('POST', '/api/notes', ({ body, staff }) => ({
    status: 201,
    body: notes.add({
      ...noteInput(body), propertyId: id(body.propertyId, 'propertyId'), tenantId: id(body.tenantId, 'tenantId'), vendorId: id(body.vendorId, 'vendorId'),
    }, staff),
  }), { write: true });
  on('DELETE', '/api/notes/:id', ({ params, staff }) => notes.remove(reqId(params), staff), { write: true });

  const vendorInput = (body) => ({
    name: text(body.name, 'name', { max: 100, label: 'A name' }),
    trade: oneOf(body.trade, Object.keys(CATEGORIES), 'trade', 'Trade'),
    cities: text(body.cities, 'cities', { max: 200, label: 'At least one city' }),
    phone: text(body.phone ?? '', 'phone', { min: 0, max: 50, label: 'The phone number' }) || null,
    email: text(body.email ?? '', 'email', { min: 0, max: 200, label: 'The email' }) || null,
  });
  on('POST', '/api/vendors', ({ body }) => ({ status: 201, body: vendors.add(vendorInput(body)) }), { write: true });
  on('PATCH', '/api/vendors/:id', ({ params, body }) => {
    const vendorId = reqId(params);
    return vendors.update(vendorId, vendorInput({ ...vendors.get(vendorId), ...body }));
  }, { write: true });
  on('GET', '/api/vendors', () => vendors.list());
  on('GET', '/api/vendors/:id', ({ params }) => vendors.get(reqId(params)));

  // Webhook: real channels cannot send X-Staff-Id, so this route does not require it.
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
  });

  if (config.demoMode) {
    on('GET', '/api/demo/messages', () => SAMPLE_MESSAGES);
    on('POST', '/api/demo/reset', async () => { await seed(db, now()); }, { write: true });
    on('POST', '/api/demo/skip', ({ body }) => {
      clock.skip(oneOf(body.hours, SKIP_HOURS, 'hours') * 3600_000);
    }, { write: true });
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

  function currentStaff(req, write) {
    const header = req.headers['x-staff-id'];
    if (header === undefined) {
      if (write) throw unauthorized('Choose who you are acting as before making changes');
      return null;
    }
    const staff = repos.staff.get(Number(header));
    if (!staff) throw unauthorized('Unknown staff member in X-Staff-Id');
    return staff;
  }

  const send = (res, status, body) => {
    if (body === undefined) { res.writeHead(status === 200 ? 204 : status).end(); return; }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body));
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
      const staff = currentStaff(req, route.write);
      const { raw, body } = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : { raw: '', body: {} };
      const out = await route.handler({ params, query: url.searchParams, body, rawBody: raw, staff, req });
      if (req.method !== 'GET') {
        rev++;
        const sending = tick();
        if (mail.name === 'simulated') await sending; // a real mail server may be slow: don't make people wait
      }
      if (out && typeof out === 'object' && 'status' in out && 'body' in out) send(res, out.status, out.body);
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
