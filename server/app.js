// HTTP layer on node:http: routes check input, identify the acting staff member,
// call one service function and return JSON. No business rules live here.
import { makeRepos } from './db/repos.js';
import { seed } from './db/seed.js';
import { makeTriage } from './services/triage.js';
import { makeIntake } from './services/intake.js';
import { makeRequests } from './services/requests.js';
import { AppError, badRequest, unauthorized, notFound } from './services/errors.js';
import { LEVELS } from './domain/weights.js';
import { isCategory } from './domain/categories.js';
import { SAMPLE_MESSAGES } from './providers/messaging/sample-messages.js';

export const CHANNELS = ['phone', 'whatsapp', 'email', 'in_person'];
const STATUSES = ['new', 'in_progress', 'waiting', 'closed'];
const MAX_BODY = 100_000;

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

// ---------- Wiring ----------
/**
 * @param {{db: import('node:sqlite').DatabaseSync, llm: object, messaging: object,
 *          config: {demoMode: boolean, llmTimeoutMs: number, messagingProvider: string},
 *          clock?: () => Date}} deps
 */
export function createApp({ db, llm, messaging, config, clock = () => new Date() }) {
  const repos = makeRepos(db);
  const triage = makeTriage({ repos, llm, llmTimeoutMs: config.llmTimeoutMs });
  const intake = makeIntake({ db, repos, triage, clock });
  const requests = makeRequests({ db, repos, triage, clock });

  const routes = [];
  const on = (method, path, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
    routes.push({ method, re, keys, handler, ...opts });
  };
  const reqId = (p) => id(Number(p.id), 'id', { nullable: false });

  on('GET', '/api/health', () => ({ ok: true }));

  on('GET', '/api/staff', () => repos.staff.list());

  on('GET', '/api/requests', ({ query }) => requests.list({
    status: oneOf(query.get('status') ?? 'open', ['open', 'closed', 'all'], 'status'),
    assignee: query.get('assignee') ?? undefined,
    overdue: query.get('overdue') === '1',
  }));

  on('POST', '/api/requests', async ({ body, staff }) => {
    const newId = await intake.create({
      text: text(body.text, 'text', { label: 'A description of the problem' }),
      channel: oneOf(body.channel, CHANNELS, 'channel', 'Channel'),
      propertyId: id(body.propertyId, 'propertyId'),
      tenantId: id(body.tenantId, 'tenantId'),
    }, staff);
    return { status: 201, body: requests.get(newId) };
  }, { write: true });

  on('GET', '/api/requests/:id', ({ params }) => requests.get(reqId(params)));

  on('PATCH', '/api/requests/:id', ({ params, body, staff }) => {
    const allowed = ['status', 'assigneeId', 'contractorId', 'propertyId', 'tenantId', 'category'];
    const patch = {};
    for (const k of allowed) if (k in body) patch[k] = body[k];
    if (!Object.keys(patch).length) throw badRequest(`Send at least one of: ${allowed.join(', ')}`);
    if ('status' in patch) oneOf(patch.status, STATUSES, 'status', 'Status');
    if ('category' in patch && !isCategory(patch.category)) throw badRequest('That category does not exist', 'category');
    for (const k of ['assigneeId', 'contractorId', 'propertyId', 'tenantId']) if (k in patch) id(patch[k], k);
    return requests.update(reqId(params), patch, staff);
  }, { write: true });

  on('POST', '/api/requests/:id/level', ({ params, body, staff }) => requests.changeLevel(reqId(params), {
    level: oneOf(body.level, LEVELS, 'level', 'Level'),
    reason: text(body.reason, 'reason', { min: 5, max: 500, label: 'A reason for changing the level' }),
  }, staff), { write: true });

  // Webhook: real providers cannot send X-Staff-Id, so this route does not require it.
  on('POST', '/api/inbound/:provider', async ({ params, req, body, rawBody }) => {
    if (params.provider !== messaging.name) throw notFound(`No messaging provider called "${params.provider}"`);
    if (!messaging.verify(req, rawBody)) throw unauthorized('Webhook signature check failed');
    let msg;
    try {
      msg = messaging.parseInbound(body);
    } catch (err) {
      if (err.code !== 'invalid_payload') throw err;
      console.warn('Invalid inbound payload:', rawBody);
      throw badRequest(err.message);
    }
    return { status: 201, body: { requestId: await intake.createFromMessage(msg) } };
  });

  if (config.demoMode) {
    on('GET', '/api/demo/messages', () => SAMPLE_MESSAGES);
    on('POST', '/api/demo/reset', async () => { await seed(db, clock()); }, { write: true });
  }

  // ---------- Request handling ----------
  async function readBody(req) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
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
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  };

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (!url.pathname.startsWith('/api/')) {
        // ponytail: placeholder until the page is built in M5a; then serve web/dist here.
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
          .end('Request desk API is running. Try GET /api/requests');
        return;
      }
      let match;
      const route = routes.find((r) => r.method === req.method && (match = r.re.exec(url.pathname)));
      if (!route) throw notFound('No such endpoint');
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      const staff = currentStaff(req, route.write);
      const { raw, body } = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : { raw: '', body: {} };
      const out = await route.handler({ params, query: url.searchParams, body, rawBody: raw, staff, req });
      if (out && typeof out === 'object' && 'status' in out && 'body' in out) send(res, out.status, out.body);
      else send(res, 200, out);
    } catch (err) {
      if (err instanceof AppError) {
        send(res, err.status, { error: { code: err.code, message: err.message, ...(err.field && { field: err.field }) } });
      } else {
        console.error(err);
        send(res, 500, { error: { code: 'internal', message: "Couldn't save. Try again." } });
      }
    }
  };
}
