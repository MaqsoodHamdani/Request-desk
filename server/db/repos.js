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
         (SELECT w.asked_at FROM decisions w WHERE w.request_id = r.id AND w.status = 'waiting') AS decision_asked_at,
         s.name AS assignee_name, c.name AS contractor_name, k.name AS checked_by_name
  FROM requests r
  LEFT JOIN properties p ON p.id = r.property_id
  LEFT JOIN tenants t ON t.id = r.tenant_id
  LEFT JOIN staff s ON s.id = r.assignee_id
  LEFT JOIN staff k ON k.id = r.checked_by
  LEFT JOIN requests d ON d.id = r.duplicate_of
  LEFT JOIN contractors c ON c.id = r.contractor_id`;

// A finished job: closed, and not just merged into another request.
const JOB = "r.status = 'closed' AND r.merged_into IS NULL";

const PROPERTY_SELECT = `
  SELECT p.*, m.name AS main_name, b.name AS backup_name
  FROM properties p
  LEFT JOIN staff m ON m.id = p.main_staff_id
  LEFT JOIN staff b ON b.id = p.backup_staff_id`;

const VISIT_SELECT = `
  SELECT v.*, p.ref AS property_ref, p.address AS property_address, p.country, p.zone, p.importance,
         s.name AS assignee_name, c.name AS vendor_name, r.level, r.safety_hazard, r.received_at, r.mode, r.status AS request_status, d.status AS cost_status
  FROM visits v
  LEFT JOIN decisions d ON d.id = v.decision_id
  LEFT JOIN contractors c ON c.id = v.contractor_id
  JOIN properties p ON p.id = v.property_id
  LEFT JOIN staff s ON s.id = v.assignee_id
  LEFT JOIN requests r ON r.id = v.request_id`;

// A request that is done needs nobody any more, unless they were already there.
const VISIT_NEEDED = "(v.request_id IS NULL OR r.status <> 'closed' OR v.arrived_at IS NOT NULL OR v.finished_at IS NOT NULL)";

const NOTE_SELECT = `
  SELECT n.*, a.name AS author_name, x.name AS remover_name, c.name AS contractor_name, t.full_name AS tenant_name,
         r.summary AS source_summary
  FROM notes n
  LEFT JOIN staff a ON a.id = n.author_id
  LEFT JOIN staff x ON x.id = n.removed_by
  LEFT JOIN contractors c ON c.id = n.contractor_id
  LEFT JOIN tenants t ON t.id = n.tenant_id
  LEFT JOIN requests r ON r.id = n.source_request_id`;
const DECISION_SELECT = `
  SELECT d.*, q.name AS asker_name, a.name AS answerer_name, u.action AS rule_action,
         r.summary, r.level, r.status AS request_status, r.category, r.property_id, r.contractor_id,
         p.ref AS property_ref, p.address AS property_address, p.city AS property_city, p.main_staff_id, p.backup_staff_id,
         c.name AS contractor_name, t.full_name AS tenant_name
  FROM decisions d
  JOIN requests r ON r.id = d.request_id
  JOIN staff q ON q.id = d.asked_by
  LEFT JOIN staff a ON a.id = d.answered_by
  LEFT JOIN rules u ON u.id = d.rule_id
  LEFT JOIN properties p ON p.id = r.property_id
  LEFT JOIN contractors c ON c.id = r.contractor_id
  LEFT JOIN tenants t ON t.id = r.tenant_id`;

const RULE_SELECT = `
  SELECT u.*, p.ref AS property_ref, a.name AS creator_name, x.name AS remover_name,
         (SELECT COUNT(*) FROM decisions d WHERE d.rule_id = u.id) AS handled
  FROM rules u
  LEFT JOIN properties p ON p.id = u.property_id
  LEFT JOIN staff a ON a.id = u.created_by
  LEFT JOIN staff x ON x.id = u.removed_by`;
const NEWEST = 'ORDER BY n.created_at DESC, n.id DESC';

const toRequest = (row) => {
  const r = camel(row);
  if (r) r.reasons = JSON.parse(r.reasons);
  return r;
};

const toDecision = (d) => d && { ...d, facts: JSON.parse(d.facts) };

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
      // The office. Field staff don't sign in or take requests, so only field.people() lists them.
      list: () => all("SELECT * FROM staff WHERE role <> 'field' ORDER BY id"),
      get: (id) => one("SELECT * FROM staff WHERE id = ? AND role <> 'field'", id),
      insert: (s) => insert(db, 'staff', s),
      byEmail: (email) => one("SELECT * FROM staff WHERE email = ? AND role <> 'field'", email),
      // Signing in: the field team too, who then see only their own visits.
      account: (id) => one('SELECT * FROM staff WHERE id = ?', id),
      accountByEmail: (email) => one('SELECT * FROM staff WHERE email = ?', email),
      update: (id, patch) => update(db, 'staff', id, patch),
      // The Team page: everyone, the field team and people who have left included.
      everyone: () => all("SELECT * FROM staff ORDER BY CASE role WHEN 'lead' THEN 0 WHEN 'coordinator' THEN 1 ELSE 2 END, name"),
      visitsAfter: (id, day) => db.prepare('SELECT COUNT(*) AS n FROM visits WHERE assignee_id = ? AND day > ? AND finished_at IS NULL').get(id, day).n,
    },
    field: {
      people: () => all("SELECT * FROM staff WHERE role = 'field' ORDER BY name"),
      /** What the office changed about someone's visits since then: given to them, taken off them, moved. */
      changes: (name, since) => all(`SELECT a.created_at, a.from_value, a.to_value, a.reason FROM activity a
        WHERE a.type = 'visit_assigned' AND (a.from_value = ? OR a.to_value = ?) AND a.created_at >= ? ORDER BY a.created_at DESC, a.id DESC LIMIT 20`, name, name, since),
    },
    visits: {
      get: (id) => one(`${VISIT_SELECT} WHERE v.id = ?`, id),
      onDay: (day) => all(`${VISIT_SELECT} WHERE v.day = ? AND ${VISIT_NEEDED} ORDER BY v.id`, day),
      /** From earlier days, and nobody was ever given them. */
      leftBefore: (day) => all(`${VISIT_SELECT} WHERE v.day < ? AND v.assignee_id IS NULL AND v.finished_at IS NULL AND ${VISIT_NEEDED} ORDER BY v.id`, day),
      ofDecision: (decisionId) => one('SELECT * FROM visits WHERE decision_id = ?', decisionId),
      /** Someone's visits from one day to another, done or not, needed or not. */
      ofPerson: (personId, from, to) => all(`${VISIT_SELECT} WHERE v.assignee_id = ? AND v.day BETWEEN ? AND ? ORDER BY v.day, v.id`, personId, from, to),
      /** Sent back by the field team, for requests still open: the office has something to do. */
      sentBack: () => all(`${VISIT_SELECT} WHERE v.back_at IS NOT NULL AND r.status <> 'closed'`),
      clearBack: (requestId) => db.prepare('UPDATE visits SET back_at = NULL, back_reason = NULL WHERE request_id = ?').run(requestId),
      /** Minutes on site of the latest finished visits for requests of one category, newest first. */
      took: (category, limit) => all(`SELECT CAST(ROUND((julianday(v.finished_at) - julianday(v.arrived_at)) * 1440) AS INTEGER) AS minutes FROM visits v
        JOIN requests r ON r.id = v.request_id WHERE r.category = ? AND v.arrived_at IS NOT NULL AND v.finished_at IS NOT NULL
        ORDER BY v.finished_at DESC LIMIT ?`, category, limit).map((x) => x.minutes),
      ofRequest: (requestId) => all(`${VISIT_SELECT} WHERE v.request_id = ? ORDER BY v.day, v.id`, requestId),
      /** Not finished and not handed to a vendor, for requests still open. */
      openForRequests: () => all(`${VISIT_SELECT} WHERE v.request_id IS NOT NULL AND v.finished_at IS NULL AND (v.contractor_id IS NULL OR d.status IN ('declined', 'withdrawn')) AND r.status <> 'closed'`),
      /** A merged report's visits belong to the request it joined. */
      repoint: (fromId, toId) => db.prepare('UPDATE visits SET request_id = ? WHERE request_id = ?').run(toId, fromId),
      insert: (v) => insert(db, 'visits', v),
      update: (id, patch) => update(db, 'visits', id, patch),
    },
    propertyUses: {
      forProperty: (propertyId) => all('SELECT * FROM property_uses WHERE property_id = ? ORDER BY starts_on DESC', propertyId),
      /** Uses at this property sharing a day with startsOn..endsOn; an empty end date runs on for ever. */
      overlapping: (propertyId, startsOn, endsOn) => all(`SELECT * FROM property_uses WHERE property_id = ?
        AND starts_on <= ? AND COALESCE(ends_on, '9999-12-31') >= ?`, propertyId, endsOn ?? '9999-12-31', startsOn),
      endingFrom: (day) => all('SELECT u.*, p.ref FROM property_uses u JOIN properties p ON p.id = u.property_id WHERE u.ends_on >= ? ORDER BY u.ends_on, p.ref', day),
      insert: (u) => insert(db, 'property_uses', u),
    },
    loans: {
      open: () => all(`SELECT l.*, COALESCE(p.ref, '#' || l.request_id) AS ref, s.name AS staff_name, t.name AS returns_to_name FROM loans l
        LEFT JOIN properties p ON p.id = l.property_id JOIN staff s ON s.id = l.staff_id LEFT JOIN staff t ON t.id = l.returns_to
        WHERE l.returned_at IS NULL ORDER BY l.role = 'assignee', ref, l.role`),
      insert: (l) => insert(db, 'loans', l),
      close: (id, at) => db.prepare('UPDATE loans SET returned_at = ? WHERE id = ?').run(at, id),
    },
    sessions: {
      insert: (s) => insert(db, 'sessions', s),
      get: (tokenHash) => one('SELECT * FROM sessions WHERE token_hash = ?', tokenHash),
      remove: (tokenHash) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash),
      removeExpired: (nowMs) => db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowMs),
    },
    modePeriods: {
      list: () => all('SELECT m.*, s.name AS created_by_name FROM mode_periods m LEFT JOIN staff s ON s.id = m.created_by ORDER BY m.starts_on'),
      get: (id) => one('SELECT * FROM mode_periods WHERE id = ?', id),
      /** Periods sharing at least one day with startsOn..endsOn, both days included. */
      overlapping: (startsOn, endsOn) => all('SELECT * FROM mode_periods WHERE starts_on <= ? AND ends_on >= ?', endsOn, startsOn),
      insert: (p) => insert(db, 'mode_periods', p),
      remove: (id) => db.prepare('DELETE FROM mode_periods WHERE id = ?').run(id),
    },
    absences: {
      current: (staffId, now) => one('SELECT * FROM absences WHERE staff_id = ? AND back_at > ? ORDER BY id DESC LIMIT 1', staffId, now),
      latest: (staffId) => one('SELECT * FROM absences WHERE staff_id = ? ORDER BY id DESC LIMIT 1', staffId),
      insert: (a) => insert(db, 'absences', a),
      update: (id, patch) => update(db, 'absences', id, patch),
    },
    properties: {
      get: (id) => one(`${PROPERTY_SELECT} WHERE p.id = ?`, id),
      listFull: () => all(`${PROPERTY_SELECT} ORDER BY p.ref`),
      /** Everyone who finished a request at a property, or wrote a note about it or its tenants. One row per person. */
      whoKnows: () => all(`
        SELECT k.property_id, k.staff_id, s.name AS staff_name FROM (
          SELECT r.property_id, a.actor_id AS staff_id FROM activity a JOIN requests r ON r.id = a.request_id WHERE a.type = 'closed'
          UNION
          SELECT COALESCE(n.property_id, t.property_id), n.author_id FROM notes n LEFT JOIN tenants t ON t.id = n.tenant_id WHERE n.removed_at IS NULL
        ) k JOIN staff s ON s.id = k.staff_id WHERE k.property_id IS NOT NULL`),
      list: () => all('SELECT id, ref, address, city, country FROM properties ORDER BY ref'),
      insert: (p) => insert(db, 'properties', p),
      update: (id, patch) => update(db, 'properties', id, patch),
    },
    propertyVendors: {
      list: () => all('SELECT v.property_id, v.contractor_id, c.name AS contractor_name FROM property_vendors v JOIN contractors c ON c.id = v.contractor_id ORDER BY c.name'),
      ofVendor: (contractorId) => all('SELECT p.id, p.ref, p.address, p.city FROM property_vendors v JOIN properties p ON p.id = v.property_id WHERE v.contractor_id = ? ORDER BY p.ref', contractorId),
      /** Attached vendors, with the jobs each did at this property. */
      atProperty: (propertyId) => all(`
        SELECT c.*, COUNT(r.id) AS jobs, MAX(r.closed_at) AS last_job_at
        FROM property_vendors v JOIN contractors c ON c.id = v.contractor_id
        LEFT JOIN requests r ON r.contractor_id = c.id AND r.property_id = v.property_id AND ${JOB}
        WHERE v.property_id = ? GROUP BY c.id ORDER BY c.name`, propertyId),
      has: (propertyId, contractorId) => Boolean(one('SELECT 1 AS found FROM property_vendors WHERE property_id = ? AND contractor_id = ?', propertyId, contractorId)),
      attach: (propertyId, contractorId) => insert(db, 'property_vendors', { propertyId, contractorId }),
      detach: (propertyId, contractorId) => db.prepare('DELETE FROM property_vendors WHERE property_id = ? AND contractor_id = ?').run(propertyId, contractorId),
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
      atProperty: (propertyId) => all('SELECT * FROM tenants WHERE property_id = ? ORDER BY id', propertyId),
      insert: (t) => insert(db, 'tenants', t),
    },
    knownSenders: {
      propertyOf: (contact) => one('SELECT property_id FROM known_senders WHERE contact = ?', contactKey(contact))?.propertyId ?? null,
      remember: (contact, propertyId) => db.prepare('INSERT INTO known_senders (contact, property_id) VALUES (?, ?) ON CONFLICT (contact) DO UPDATE SET property_id = excluded.property_id').run(contactKey(contact), propertyId),
      forget: (contact) => db.prepare('DELETE FROM known_senders WHERE contact = ?').run(contactKey(contact)),
    },
    contractors: {
      get: (id) => one('SELECT * FROM contractors WHERE id = ?', id),
      list: () => all('SELECT id, name, trade, cities FROM contractors ORDER BY name'),
      listFull: () => all(`
        SELECT c.*, (SELECT COUNT(*) FROM property_vendors v WHERE v.contractor_id = c.id) AS properties,
               COUNT(r.id) AS jobs, MAX(r.closed_at) AS last_job_at
        FROM contractors c LEFT JOIN requests r ON r.contractor_id = c.id AND ${JOB}
        GROUP BY c.id ORDER BY c.name`),
      insert: (c) => insert(db, 'contractors', c),
      update: (id, patch) => update(db, 'contractors', id, patch),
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
      openAt: (propertyId) => db.prepare(`${REQUEST_SELECT} WHERE r.property_id = ? AND r.status <> 'closed'`).all(propertyId).map(toRequest),
      /** Finished jobs matching every given column, newest first. `before`: only those closed earlier than this time. */
      pastJobs(match, { before = '9999', limit = -1 } = {}) {
        const keys = Object.keys(match);
        return all(`
          SELECT r.id, r.summary, r.resolution_note, r.closed_at, p.id AS property_id, p.ref AS property_ref,
                 c.id AS contractor_id, c.name AS contractor_name, s.id AS handled_by_id, s.name AS handled_by_name
          FROM requests r
          LEFT JOIN properties p ON p.id = r.property_id
          LEFT JOIN contractors c ON c.id = r.contractor_id
          LEFT JOIN activity a ON a.request_id = r.id AND a.type = 'closed'
          LEFT JOIN staff s ON s.id = a.actor_id
          WHERE ${[JOB, 'r.closed_at < ?', ...keys.map((k) => `r.${snake(k)} = ?`)].join(' AND ')}
          ORDER BY r.closed_at DESC, r.id DESC LIMIT ?`, before, ...keys.map((k) => match[k]), limit);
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
      /** Open ones that are not marked as a duplicate themselves, newest first. */
      openOriginals: () => all("SELECT id, property_id, tenant_id, sender FROM requests WHERE status <> 'closed' AND duplicate_of IS NULL ORDER BY received_at DESC, id DESC"),
      /** Finished, not merged into another one, newest first. */
      closedBetween: (since, until) => all(`
        SELECT id, property_id, tenant_id, sender, category, summary, closed_at FROM requests
        WHERE status = 'closed' AND merged_into IS NULL AND closed_at >= ? AND closed_at <= ? ORDER BY closed_at DESC, id DESC`, since, until),
      mergedInto: (id) => db.prepare(`${REQUEST_SELECT} WHERE r.merged_into = ? ORDER BY r.received_at, r.id`).all(id).map(toRequest),
      /** Whatever pointed at `fromId` now points at `toId`, from `at` on. */
      repoint(fromId, toId, at) {
        db.prepare('UPDATE requests SET merged_into = ?, merged_at = ? WHERE merged_into = ?').run(toId, at, fromId);
        db.prepare('UPDATE requests SET duplicate_of = ? WHERE duplicate_of = ? AND id <> ?').run(toId, fromId, toId);
      },
    },
    notes: {
      get: (id) => one(`${NOTE_SELECT} WHERE n.id = ?`, id),
      forProperty: (id) => all(`${NOTE_SELECT} WHERE n.property_id = ? AND n.removed_at IS NULL ${NEWEST}`, id),
      forTenant: (id) => all(`${NOTE_SELECT} WHERE n.tenant_id = ? AND n.removed_at IS NULL ${NEWEST}`, id),
      /** Every note about a property or one of its tenants. */
      atProperties: () => all(`${NOTE_SELECT.replace('n.*,', 'n.*, COALESCE(n.property_id, t.property_id) AS place_id,')} WHERE n.contractor_id IS NULL AND n.removed_at IS NULL ${NEWEST}`),
      /** Removed ones too: a vendor has no log to keep them in. */
      forVendor: (id) => all(`${NOTE_SELECT} WHERE n.contractor_id = ? ${NEWEST}`, id),
      invoicingOfAttached: (propertyId) => all(`${NOTE_SELECT} WHERE n.invoicing = 1 AND n.removed_at IS NULL
        AND n.contractor_id IN (SELECT contractor_id FROM property_vendors WHERE property_id = ?) ORDER BY c.name, n.created_at DESC`, propertyId),
      /** About the property or its tenants, or written while finishing a request there. Removed ones too. */
      forLog: (propertyId) => all(`${NOTE_SELECT} WHERE n.property_id = ?1 OR t.property_id = ?1 OR r.property_id = ?1 ${NEWEST}`, propertyId),
      insert: (n) => insert(db, 'notes', n),
      update: (id, patch) => update(db, 'notes', id, patch),
    },
    activity: {
      insert: (a) => insert(db, 'activity', a),
      listForRequest: (requestId) => all(`
        SELECT a.*, s.name AS actor_name FROM activity a
        LEFT JOIN staff s ON s.id = a.actor_id
        WHERE a.request_id = ? ORDER BY a.created_at, a.id`, requestId),
      /** What people did to a property and its requests. Automatic steps, such as ranking, are left out. */
      listForProperty: (propertyId) => all(`
        SELECT a.*, s.name AS actor_name, r.summary AS request_summary, c.name AS contractor_name,
          r.assignee_id AS request_assignee_id, r.status AS request_status
        FROM activity a LEFT JOIN requests r ON r.id = a.request_id LEFT JOIN staff s ON s.id = a.actor_id
        LEFT JOIN contractors c ON c.id = r.contractor_id
        WHERE (a.property_id = ?1 OR r.property_id = ?1)
          AND a.type NOT IN ('replied', 'duplicate_flagged') AND NOT (a.type = 'classified' AND a.actor_id IS NULL)
        ORDER BY a.created_at DESC, a.id DESC`, propertyId),
      /** What others did between two times to someone's requests and to those at properties where they are the main person. Newest first. */
      missedBy: (staffId, from, to) => all(`
        SELECT a.*, s.name AS actor_name, r.summary AS request_summary
        FROM activity a JOIN requests r ON r.id = a.request_id
        LEFT JOIN staff s ON s.id = a.actor_id LEFT JOIN properties p ON p.id = r.property_id
        WHERE (r.assignee_id = ?1 OR p.main_staff_id = ?1) AND a.created_at > ?2 AND a.created_at <= ?3
          AND a.actor_id IS NOT ?1 AND (a.actor_id IS NOT NULL OR a.type = 'created')
        ORDER BY a.created_at DESC, a.id DESC`, staffId, from, to),
      recent: (limit) => all(`
        SELECT a.*, s.name AS actor_name, r.channel, r.sender, r.level, r.assignee_id, r.status, p.ref AS property_ref, t.full_name AS tenant_name
        FROM activity a
        JOIN requests r ON r.id = a.request_id
        LEFT JOIN staff s ON s.id = a.actor_id
        LEFT JOIN properties p ON p.id = r.property_id
        LEFT JOIN tenants t ON t.id = r.tenant_id
        ORDER BY a.created_at DESC, a.id DESC LIMIT ?`, limit),
    },
    decisions: {
      insert: (d) => insert(db, 'decisions', d),
      update: (id, patch) => update(db, 'decisions', id, patch),
      get: (id) => toDecision(one(`${DECISION_SELECT} WHERE d.id = ?`, id)),
      waiting: () => all(`${DECISION_SELECT} WHERE d.status = 'waiting'`).map(toDecision),
      decided: () => all(`${DECISION_SELECT} WHERE d.status <> 'waiting' ORDER BY d.answered_at DESC, d.id DESC`).map(toDecision),
      ofRequest: (requestId) => all(`${DECISION_SELECT} WHERE d.request_id = ? ORDER BY d.asked_at DESC, d.id DESC`, requestId).map(toDecision),
      /** Answered by a person and still a good example. */
      precedents: (type, exceptId) => all(`${DECISION_SELECT} WHERE d.type = ? AND d.id <> ? AND d.answered_as IN ('owner', 'lead') AND d.is_example = 1`, type, exceptId).map(toDecision),
      lastApproved: (requestId) => toDecision(one("SELECT cost_cents, answered_at, facts FROM decisions WHERE request_id = ? AND type = 'spending' AND status = 'approved' ORDER BY answered_at DESC, id DESC LIMIT 1", requestId)),
      hasDeclined: (requestId, type) => Boolean(one("SELECT 1 AS found FROM decisions WHERE request_id = ? AND type = ? AND status = 'declined'", requestId, type)),
      countBy: (from, to) => all('SELECT answered_as, COUNT(*) AS n FROM decisions WHERE answered_as IS NOT NULL AND answered_at > ? AND answered_at <= ? GROUP BY answered_as', from, to),
    },
    rules: {
      insert: (r) => insert(db, 'rules', r),
      update: (id, patch) => update(db, 'rules', id, patch),
      get: (id) => one(`${RULE_SELECT} WHERE u.id = ?`, id),
      live: () => all(`${RULE_SELECT} WHERE u.removed_at IS NULL ORDER BY u.body IS NOT NULL DESC, u.type = 'spending' DESC, u.type, p.ref, u.category, u.over_cents, u.id`),
      removed: () => all(`${RULE_SELECT} WHERE u.removed_at IS NOT NULL ORDER BY u.removed_at DESC, u.id DESC`),
    },
    alerts: {
      insert: (a) => insert(db, 'alerts', a),
      open: () => all('SELECT * FROM alerts WHERE cleared_at IS NULL ORDER BY due_at'),
      cleared: (limit) => all('SELECT a.*, s.name AS cleared_by_name FROM alerts a LEFT JOIN staff s ON s.id = a.cleared_by WHERE a.cleared_at IS NOT NULL ORDER BY a.cleared_at DESC, a.id DESC LIMIT ?', limit),
      clearedByHand: () => all('SELECT request_id, type, due_at FROM alerts WHERE cleared_by IS NOT NULL'),
      clear: (id, at, by = null) => update(db, 'alerts', id, { clearedAt: at, clearedBy: by }),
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
