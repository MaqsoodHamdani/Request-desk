-- Times are ISO-8601 text in UTC. After changing this file, raise SCHEMA_VERSION
-- in connection.js: an older demo database is then rebuilt on start.

CREATE TABLE IF NOT EXISTS staff (
  id   INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE, -- lower case; what people type to sign in
  role  TEXT NOT NULL CHECK (role IN ('coordinator', 'lead', 'field')), -- field: does the physical work; signs in to see only their own visits
  ends_on TEXT, -- seasonal staff: their last working day; empty for everyone else
  starts_on     TEXT, -- seasonal field staff: their first working day
  hours_per_day REAL, -- field staff only, like the three below
  home_zone     TEXT, -- where their day starts and ends
  skill         TEXT CHECK (skill IN ('cleaning', 'maintenance')),
  CHECK ((role = 'field') = (hours_per_day IS NOT NULL AND home_zone IS NOT NULL AND skill IS NOT NULL))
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
  zone         TEXT, -- where the field team finds it; empty: no field team there, vendors only
  importance   TEXT NOT NULL DEFAULT 'standard' CHECK (importance IN ('standard', 'key')), -- key: commercially important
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
  needs_check     TEXT, -- why a person should confirm the priority; empty once they did
  ai_confidence   INTEGER CHECK (ai_confidence BETWEEN 0 AND 100), -- how sure AI was; empty when it did not answer
  checked_by      INTEGER REFERENCES staff(id), -- who confirmed or set the priority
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
  merged_into     INTEGER REFERENCES requests(id),
  merged_at       TEXT, -- into the request that merged_into names now
  mode            TEXT NOT NULL DEFAULT 'standard' CHECK (mode IN ('standard', 'peak')) -- operating mode it arrived in; keeps its time limits
);

-- A property's place, or an open request, given to a seasonal person, and who it goes back to after their last day.
CREATE TABLE IF NOT EXISTS loans (
  id          INTEGER PRIMARY KEY,
  property_id INTEGER REFERENCES properties(id),
  request_id  INTEGER REFERENCES requests(id),
  role        TEXT NOT NULL CHECK (role IN ('main', 'backup', 'assignee')),
  staff_id    INTEGER NOT NULL REFERENCES staff(id),
  returns_to  INTEGER REFERENCES staff(id), -- empty: the place was empty before
  created_at  TEXT NOT NULL,
  returned_at TEXT,
  CHECK ((property_id IS NULL) <> (request_id IS NULL) AND (request_id IS NULL) = (role <> 'assignee'))
);

-- What a property is used for, and when: a holiday let in summer, a monthly let in winter.
-- The one in force today is the current use; past ones stay as history.
CREATE TABLE IF NOT EXISTS property_uses (
  id          INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  use         TEXT NOT NULL CHECK (use IN ('holiday_let', 'monthly_let', 'long_let', 'other')),
  starts_on   TEXT NOT NULL,
  ends_on     TEXT, -- empty: no end date
  created_by  INTEGER REFERENCES staff(id),
  created_at  TEXT NOT NULL,
  CHECK (ends_on IS NULL OR starts_on <= ends_on)
);

-- Physical work at a property on one day: scheduled (a changeover, an inspection) or for a request, which may have several.
-- Who does it is the assignee; changes to it are in the activity log. A fixed visit never moves: its day, person and window stay.
-- due_at: set by the team lead. Empty: a request's visit is due when the request must be finished, read live.
CREATE TABLE IF NOT EXISTS visits (
  id          INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  request_id  INTEGER REFERENCES requests(id),
  title       TEXT NOT NULL,
  skill       TEXT NOT NULL CHECK (skill IN ('cleaning', 'maintenance')),
  fixed       INTEGER NOT NULL DEFAULT 0 CHECK (fixed IN (0, 1)),
  day         TEXT NOT NULL, -- in the property's timezone
  window_from TEXT, -- 'HH:MM', for a fixed visit
  window_to   TEXT,
  minutes     INTEGER NOT NULL CHECK (minutes > 0),
  assignee_id INTEGER REFERENCES staff(id),
  contractor_id INTEGER REFERENCES contractors(id), -- the field team had no room: an outside vendor does it instead
  decision_id INTEGER REFERENCES decisions(id), -- the vendor's cost: declined, the visit waits for the field team again
  due_at      TEXT,
  assigned_at TEXT,
  arrived_at  TEXT,
  finished_at TEXT,
  back_at     TEXT, -- the field person sent it back (can't make it, or it needs another visit) and the office hasn't acted yet
  back_reason TEXT,
  created_at  TEXT NOT NULL,
  CHECK (fixed = 0 OR (window_from IS NOT NULL AND window_to IS NOT NULL))
);

-- Operating modes by date, planned by the team lead. Days with no period run on the standard settings.
-- Dates are days in each property's timezone, the last day included.
CREATE TABLE IF NOT EXISTS mode_periods (
  id         INTEGER PRIMARY KEY,
  mode       TEXT NOT NULL CHECK (mode = 'peak'),
  starts_on  TEXT NOT NULL,
  ends_on    TEXT NOT NULL,
  created_by INTEGER REFERENCES staff(id),
  created_at TEXT NOT NULL,
  CHECK (starts_on <= ends_on)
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

-- What the app does with a decision without asking the team lead. An empty property, category or amount means any.
-- `body` is a rule in plain words: AI finds the questions it fits, so it has no type.
CREATE TABLE IF NOT EXISTS rules (
  id          INTEGER PRIMARY KEY,
  type        TEXT CHECK (type IN ('spending', 'exception', 'vendor_conflict', 'tenant_dispute')),
  body        TEXT,
  property_id INTEGER REFERENCES properties(id),
  category    TEXT,
  over_cents  INTEGER,
  up_to_cents INTEGER,
  action      TEXT NOT NULL CHECK (action IN ('approve', 'tell', 'owner', 'lead')),
  created_by  INTEGER REFERENCES staff(id),
  created_at  TEXT NOT NULL,
  removed_at  TEXT,
  removed_by  INTEGER REFERENCES staff(id),
  mode        TEXT CHECK (mode = 'peak'), -- only while Peak is in force; empty: always
  CHECK ((body IS NULL) = (type IS NOT NULL)),
  CHECK (body IS NOT NULL OR action <> 'approve' OR (type = 'spending' AND up_to_cents IS NOT NULL)),
  CHECK (body IS NOT NULL OR type = 'spending' OR (over_cents IS NULL AND up_to_cents IS NULL)),
  CHECK (body IS NOT NULL OR action <> 'tell')
);

-- cost_cents is the total for the request. `facts` holds how things were when it was asked.
-- answered_as: by a rule, by the owner (a property's person or a lead wrote it down), or by the team lead.
-- told: a rule in plain words says what to do. ai_rule_id: the rule AI chose, and ai_confidence how sure it was that it chose right.
CREATE TABLE IF NOT EXISTS decisions (
  id          INTEGER PRIMARY KEY,
  request_id  INTEGER NOT NULL REFERENCES requests(id),
  type        TEXT NOT NULL CHECK (type IN ('spending', 'exception', 'vendor_conflict', 'tenant_dispute')),
  question    TEXT NOT NULL,
  cost_cents  INTEGER CHECK (cost_cents > 0),
  facts       TEXT NOT NULL,
  rule_id     INTEGER REFERENCES rules(id),
  ai_rule_id  INTEGER REFERENCES rules(id),
  ai_confidence INTEGER CHECK (ai_confidence BETWEEN 0 AND 100),
  asked_by    INTEGER NOT NULL REFERENCES staff(id),
  asked_at    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'declined', 'told', 'withdrawn')),
  answered_by INTEGER REFERENCES staff(id),
  answered_as TEXT CHECK (answered_as IN ('rule', 'owner', 'lead')),
  answered_at TEXT,
  reason      TEXT,
  is_example  INTEGER NOT NULL DEFAULT 1 CHECK (is_example IN (0, 1)),
  CHECK (type <> 'spending' OR cost_cents IS NOT NULL),
  CHECK ((status = 'waiting') = (answered_at IS NULL))
);

-- Numbers and emails that are not in the tenant list, linked to a property by staff.
CREATE TABLE IF NOT EXISTS known_senders (
  contact     TEXT PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id)
);

-- Someone is away from started_at until back_at, and cover_id does their work. seen_at: they read what happened meanwhile.
CREATE TABLE IF NOT EXISTS absences (
  id         INTEGER PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  cover_id   INTEGER NOT NULL REFERENCES staff(id),
  started_at TEXT NOT NULL,
  back_at    TEXT NOT NULL,
  seen_at    TEXT,
  CHECK (staff_id <> cover_id)
);

-- What happened to a request, or to a property itself. For a property, `reason` says what changed.
CREATE TABLE IF NOT EXISTS activity (
  id          INTEGER PRIMARY KEY,
  request_id  INTEGER REFERENCES requests(id),
  property_id INTEGER REFERENCES properties(id),
  actor_id   INTEGER REFERENCES staff(id),
  type       TEXT NOT NULL CHECK (type IN ('created', 'classified', 'level_changed', 'level_checked', 'status_changed',
                                           'assigned', 'contractor_set', 'linked', 'closed',
                                           'duplicate_flagged', 'duplicate_dismissed', 'merged', 'replied',
                                           'property_added', 'people_changed', 'fact_changed', 'vendor_attached', 'vendor_detached',
                                           'decision_asked', 'decision_answered', 'decision_withdrawn', 'decision_reopened',
                                           'use_changed', 'visit_planned', 'visit_assigned', 'visit_arrived', 'visit_finished')),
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
  type       TEXT NOT NULL CHECK (type IN ('check', 'not_started', 'on_hold', 'decision', 'not_finished', 'ai_answered', 'no_field', 'not_on_site', 'field_back')),
  due_at     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  cleared_at TEXT,
  cleared_by INTEGER REFERENCES staff(id) -- set when someone cleared it by hand: it is not raised again for the same limit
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

-- Who is signed in. Only a hash of the cookie's token is kept. No foreign key: resetting the demo
-- re-creates the same people with the same ids, and nobody has to sign in again.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  staff_id   INTEGER NOT NULL,
  expires_at INTEGER NOT NULL -- real time in ms: skipping the demo clock ahead signs nobody out
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- The same message delivered twice can never create two requests.
CREATE UNIQUE INDEX IF NOT EXISTS requests_external_id ON requests(channel, external_id) WHERE external_id IS NOT NULL;
-- A request waits for one decision at a time.
CREATE UNIQUE INDEX IF NOT EXISTS decisions_one_waiting ON decisions(request_id) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS decisions_request ON decisions(request_id);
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
CREATE INDEX IF NOT EXISTS visits_day ON visits(day);
CREATE INDEX IF NOT EXISTS visits_request ON visits(request_id);
