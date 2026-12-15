// Plain parameterised SQL. Rows come back camelCased; repositories decide nothing.

const camel = (row) => row && Object.fromEntries(
  Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const snake = (k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const bind = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v)
  : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

function insert(db, table, obj) {
  const keys = Object.keys(obj);
  const sql = `INSERT INTO ${table} (${keys.map(snake).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  return Number(db.prepare(sql).run(...keys.map((k) => bind(obj[k]))).lastInsertRowid);
}

function update(db, table, id, obj) {
  const keys = Object.keys(obj);
  if (!keys.length) return;
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${snake(k)} = ?`).join(', ')} WHERE id = ?`;
  db.prepare(sql).run(...keys.map((k) => bind(obj[k])), id);
}

const REQUEST_SELECT = `
  SELECT r.*, p.ref AS property_ref, p.city AS property_city, p.country AS property_country,
         p.address AS property_address,
         t.full_name AS tenant_name, t.phone AS tenant_phone, t.email AS tenant_email, t.language AS tenant_language,
         t.priority_flag AS tenant_flagged, t.priority_reason AS tenant_flag_reason,
         d.status AS duplicate_of_status,
         (SELECT COUNT(*) FROM requests m WHERE m.merged_into = r.id) AS merged_count,
         s.name AS assignee_name, c.name AS contractor_name
  FROM requests r
  LEFT JOIN properties p ON p.id = r.property_id
  LEFT JOIN tenants t ON t.id = r.tenant_id
  LEFT JOIN staff s ON s.id = r.assignee_id
  LEFT JOIN requests d ON d.id = r.duplicate_of
  LEFT JOIN contractors c ON c.id = r.contractor_id`;

const toRequest = (row) => {
  const r = camel(row);
  if (r) r.reasons = JSON.parse(r.reasons);
  return r;
};

/** Digits-only phone in E.164 form, or a lower-cased email. */
export function contactKey(value) {
  const v = String(value ?? '').trim();
  if (v.includes('@')) return v.toLowerCase();
  const digits = v.replace(/\D/g, '');
  return digits ? `+${digits}` : '';
}

export function makeRepos(db) {
  const one = (sql, ...args) => camel(db.prepare(sql).get(...args));
  const all = (sql, ...args) => db.prepare(sql).all(...args).map(camel);

  return {
    staff: {
      list: () => all('SELECT * FROM staff ORDER BY id'),
      get: (id) => one('SELECT * FROM staff WHERE id = ?', id),
      insert: (s) => insert(db, 'staff', s),
    },
    properties: {
      get: (id) => one('SELECT * FROM properties WHERE id = ?', id),
      list: () => all('SELECT id, ref, address, city, country FROM properties ORDER BY ref'),
      insert: (p) => insert(db, 'properties', p),
    },
    tenants: {
      get: (id) => one('SELECT * FROM tenants WHERE id = ?', id),
      findByContact(value) {
        const key = contactKey(value);
        if (!key) return undefined;
        return key.includes('@')
          ? one('SELECT * FROM tenants WHERE lower(email) = ? ORDER BY id LIMIT 1', key)
          : one('SELECT * FROM tenants WHERE phone = ? ORDER BY id LIMIT 1', key);
      },
      list: () => all('SELECT id, property_id, full_name, phone, email FROM tenants ORDER BY full_name'),
      insert: (t) => insert(db, 'tenants', t),
    },
    contractors: {
      get: (id) => one('SELECT * FROM contractors WHERE id = ?', id),
      list: () => all('SELECT id, name, trade, cities FROM contractors ORDER BY name'),
      insert: (c) => insert(db, 'contractors', c),
    },
    requests: {
      insert: (r) => insert(db, 'requests', r),
      update: (id, patch) => update(db, 'requests', id, patch),
      get: (id) => toRequest(db.prepare(`${REQUEST_SELECT} WHERE r.id = ?`).get(id)),
      /** @param {'open'|'closed'|'all'} status */
      list(status) {
        const where = status === 'open' ? "WHERE r.status <> 'closed'"
          : status === 'closed' ? "WHERE r.status = 'closed'" : '';
        return db.prepare(`${REQUEST_SELECT} ${where}`).all().map(toRequest);
      },
      /**
       * The most recent request at the same property and category received
       * between `since` and `until` (open or closed), other than `excludeId`.
       * @returns {string|null} its received_at
       */
      findRepeat({ propertyId, category, since, until, excludeId = null }) {
        const row = db.prepare(`
          SELECT received_at FROM requests
          WHERE property_id = ? AND category = ? AND received_at >= ? AND received_at <= ?
            AND id IS NOT ?
          ORDER BY received_at DESC LIMIT 1`).get(propertyId, category, since, until, excludeId);
        return row?.received_at ?? null;
      },
      findByExternalId: (channel, externalId) =>
        one('SELECT id FROM requests WHERE channel = ? AND external_id = ?', channel, externalId)?.id ?? null,
      /** Open requests in one category, oldest first. */
      openInCategory: (category) =>
        all("SELECT id, property_id, tenant_id, sender FROM requests WHERE category = ? AND status <> 'closed' ORDER BY received_at, id", category),
      mergedInto: (id) => db.prepare(`${REQUEST_SELECT} WHERE r.merged_into = ? ORDER BY r.received_at, r.id`).all(id).map(toRequest),
      /** Whatever pointed at `fromId` now points at `toId`. */
      repoint(fromId, toId) {
        db.prepare('UPDATE requests SET merged_into = ? WHERE merged_into = ?').run(toId, fromId);
        db.prepare('UPDATE requests SET duplicate_of = ? WHERE duplicate_of = ? AND id <> ?').run(toId, fromId, toId);
      },
    },
    notes: {
      insert: (n) => insert(db, 'notes', n),
    },
    activity: {
      insert: (a) => insert(db, 'activity', a),
      listForRequest: (requestId) => all(`
        SELECT a.*, s.name AS actor_name FROM activity a
        LEFT JOIN staff s ON s.id = a.actor_id
        WHERE a.request_id = ? ORDER BY a.created_at, a.id`, requestId),
      recent: (limit) => all(`
        SELECT a.*, s.name AS actor_name, r.channel, r.sender, r.level, p.ref AS property_ref, t.full_name AS tenant_name
        FROM activity a
        JOIN requests r ON r.id = a.request_id
        LEFT JOIN staff s ON s.id = a.actor_id
        LEFT JOIN properties p ON p.id = r.property_id
        LEFT JOIN tenants t ON t.id = r.tenant_id
        ORDER BY a.created_at DESC, a.id DESC LIMIT ?`, limit),
    },
    alerts: {
      insert: (a) => insert(db, 'alerts', a),
      open: () => all('SELECT * FROM alerts WHERE cleared_at IS NULL ORDER BY due_at'),
      cleared: (limit) => all('SELECT * FROM alerts WHERE cleared_at IS NOT NULL ORDER BY cleared_at DESC, id DESC LIMIT ?', limit),
      clear: (id, at) => update(db, 'alerts', id, { clearedAt: at }),
    },
    outbox: {
      insert: (m) => insert(db, 'outbox', m),
      update: (id, patch) => update(db, 'outbox', id, patch),
      pending: () => all("SELECT * FROM outbox WHERE status = 'pending' ORDER BY id"),
      list: (limit) => all('SELECT * FROM outbox ORDER BY id DESC LIMIT ?', limit),
    },
    settings: {
      get: (key) => one('SELECT value FROM settings WHERE key = ?', key)?.value ?? null,
      set: (key, value) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(value)),
    },
  };
}
