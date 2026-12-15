-- Times are ISO-8601 text in UTC. After changing this file, raise SCHEMA_VERSION
-- in connection.js: an older demo database is then rebuilt on start.

CREATE TABLE IF NOT EXISTS staff (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('coordinator', 'lead'))
);

CREATE TABLE IF NOT EXISTS properties (
  id           INTEGER PRIMARY KEY,
  ref          TEXT NOT NULL UNIQUE,
  address      TEXT NOT NULL,
  city         TEXT NOT NULL,
  country      TEXT NOT NULL CHECK (country IN ('PT', 'ES')),
  access_info  TEXT,
  shutoff_info TEXT,
  heating_info TEXT,
  main_staff_id   INTEGER REFERENCES staff(id),
  backup_staff_id INTEGER REFERENCES staff(id),
  CHECK (main_staff_id <> backup_staff_id)
);

CREATE TABLE IF NOT EXISTS tenants (
  id              INTEGER PRIMARY KEY,
  property_id     INTEGER NOT NULL REFERENCES properties(id),
  full_name       TEXT NOT NULL,
  phone           TEXT,
  email           TEXT,
  language        TEXT NOT NULL CHECK (language IN ('en', 'pt', 'es')),
  priority_flag   INTEGER NOT NULL DEFAULT 0 CHECK (priority_flag IN (0, 1)),
  priority_reason TEXT
);

CREATE TABLE IF NOT EXISTS contractors (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL,
  trade  TEXT NOT NULL,
  phone  TEXT,
  email  TEXT,
  cities TEXT NOT NULL
);

-- Which contractors ("vendors" on screen) work at which property.
CREATE TABLE IF NOT EXISTS property_vendors (
  property_id   INTEGER NOT NULL REFERENCES properties(id),
  contractor_id INTEGER NOT NULL REFERENCES contractors(id),
  PRIMARY KEY (property_id, contractor_id)
);

CREATE TABLE IF NOT EXISTS requests (
  id              INTEGER PRIMARY KEY,
  property_id     INTEGER REFERENCES properties(id),
  tenant_id       INTEGER REFERENCES tenants(id),
  channel         TEXT NOT NULL CHECK (channel IN ('phone', 'whatsapp', 'email', 'in_person')),
  sender          TEXT,
  raw_text        TEXT NOT NULL,
  summary         TEXT NOT NULL,
  category        TEXT NOT NULL,
  category_source TEXT NOT NULL CHECK (category_source IN ('rules', 'model', 'staff')),
  level           TEXT NOT NULL CHECK (level IN ('emergency', 'urgent', 'normal', 'low')),
  level_source    TEXT NOT NULL CHECK (level_source IN ('safety_rule', 'model', 'score', 'staff')),
  level_reason    TEXT,
  safety_hazard   TEXT,
  base_score      INTEGER NOT NULL,
  reasons         TEXT NOT NULL DEFAULT '[]',
  status          TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting', 'closed')),
  hold_reason     TEXT CHECK (hold_reason IN ('contractor', 'tenant', 'other')),
  held_at         TEXT,
  assignee_id     INTEGER REFERENCES staff(id),
  contractor_id   INTEGER REFERENCES contractors(id),
  received_at     TEXT NOT NULL,
  responded_at    TEXT,
  closed_at       TEXT,
  resolution_note TEXT,
  triage_note     TEXT,
  external_id     TEXT,
  duplicate_of    INTEGER REFERENCES requests(id),
  merged_into     INTEGER REFERENCES requests(id)
);

CREATE TABLE IF NOT EXISTS notes (
  id                INTEGER PRIMARY KEY,
  property_id       INTEGER REFERENCES properties(id),
  tenant_id         INTEGER REFERENCES tenants(id),
  contractor_id     INTEGER REFERENCES contractors(id),
  body              TEXT NOT NULL,
  author_id         INTEGER REFERENCES staff(id),
  source_request_id INTEGER REFERENCES requests(id),
  created_at        TEXT NOT NULL,
  invoicing         INTEGER NOT NULL DEFAULT 0 CHECK (invoicing IN (0, 1)),
  removed_at        TEXT,
  removed_by        INTEGER REFERENCES staff(id),
  CHECK ((property_id IS NOT NULL) + (tenant_id IS NOT NULL) + (contractor_id IS NOT NULL) = 1),
  CHECK (invoicing = 0 OR tenant_id IS NULL)
);

-- What happened to a request, or to a property itself. For a property, `reason` says what changed.
CREATE TABLE IF NOT EXISTS activity (
  id          INTEGER PRIMARY KEY,
  request_id  INTEGER REFERENCES requests(id),
  property_id INTEGER REFERENCES properties(id),
  actor_id   INTEGER REFERENCES staff(id),
  type       TEXT NOT NULL CHECK (type IN ('created', 'classified', 'level_changed', 'status_changed',
                                           'assigned', 'contractor_set', 'linked', 'closed',
                                           'duplicate_flagged', 'duplicate_dismissed', 'merged', 'replied',
                                           'people_changed', 'fact_changed', 'vendor_attached', 'vendor_detached')),
  from_value TEXT,
  to_value   TEXT,
  reason     TEXT,
  created_at TEXT NOT NULL,
  CHECK ((request_id IS NOT NULL) + (property_id IS NOT NULL) = 1)
);

-- One row per alert. cleared_at is set when the request moves on.
CREATE TABLE IF NOT EXISTS alerts (
  id         INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests(id),
  type       TEXT NOT NULL CHECK (type IN ('not_started', 'on_hold', 'not_finished')),
  due_at     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  cleared_at TEXT
);

-- Every outgoing message: replies to tenants, and emails to the reviewer.
CREATE TABLE IF NOT EXISTS outbox (
  id         INTEGER PRIMARY KEY,
  request_id INTEGER REFERENCES requests(id),
  kind       TEXT NOT NULL CHECK (kind IN ('alert', 'done', 'reply')),
  channel    TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  recipient  TEXT NOT NULL,
  subject    TEXT,
  body       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'simulated', 'sent', 'failed')),
  error      TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- The same message delivered twice can never create two requests.
CREATE UNIQUE INDEX IF NOT EXISTS requests_external_id ON requests(channel, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS alerts_one_open ON alerts(request_id, type) WHERE cleared_at IS NULL;
CREATE INDEX IF NOT EXISTS requests_merged_into ON requests(merged_into);
CREATE INDEX IF NOT EXISTS requests_status_level ON requests(status, level);
CREATE INDEX IF NOT EXISTS requests_repeat ON requests(property_id, category, received_at);
CREATE INDEX IF NOT EXISTS tenants_phone ON tenants(phone);
CREATE INDEX IF NOT EXISTS tenants_email ON tenants(email);
CREATE INDEX IF NOT EXISTS notes_property ON notes(property_id);
CREATE INDEX IF NOT EXISTS notes_tenant ON notes(tenant_id);
CREATE INDEX IF NOT EXISTS notes_contractor ON notes(contractor_id);
CREATE INDEX IF NOT EXISTS activity_request ON activity(request_id);
CREATE INDEX IF NOT EXISTS activity_property ON activity(property_id);
