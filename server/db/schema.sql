-- Seven tables. Times are ISO-8601 text in UTC.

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
  heating_info TEXT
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
  level_source    TEXT NOT NULL CHECK (level_source IN ('safety_rule', 'score', 'staff')),
  safety_hazard   TEXT,
  base_score      INTEGER NOT NULL,
  reasons         TEXT NOT NULL DEFAULT '[]',
  status          TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting', 'closed')),
  assignee_id     INTEGER REFERENCES staff(id),
  contractor_id   INTEGER REFERENCES contractors(id),
  received_at     TEXT NOT NULL,
  responded_at    TEXT,
  closed_at       TEXT,
  resolution_note TEXT,
  triage_note     TEXT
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
  CHECK ((property_id IS NOT NULL) + (tenant_id IS NOT NULL) + (contractor_id IS NOT NULL) = 1)
);

CREATE TABLE IF NOT EXISTS activity (
  id         INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests(id),
  actor_id   INTEGER REFERENCES staff(id),
  type       TEXT NOT NULL CHECK (type IN ('created', 'classified', 'level_changed', 'status_changed',
                                           'assigned', 'contractor_set', 'linked', 'closed')),
  from_value TEXT,
  to_value   TEXT,
  reason     TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS requests_status_level ON requests(status, level);
CREATE INDEX IF NOT EXISTS requests_repeat ON requests(property_id, category, received_at);
CREATE INDEX IF NOT EXISTS tenants_phone ON tenants(phone);
CREATE INDEX IF NOT EXISTS tenants_email ON tenants(email);
CREATE INDEX IF NOT EXISTS notes_property ON notes(property_id);
CREATE INDEX IF NOT EXISTS notes_tenant ON notes(tenant_id);
CREATE INDEX IF NOT EXISTS notes_contractor ON notes(contractor_id);
CREATE INDEX IF NOT EXISTS activity_request ON activity(request_id);
