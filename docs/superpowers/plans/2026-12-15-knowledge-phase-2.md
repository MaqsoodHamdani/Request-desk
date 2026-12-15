# Knowledge Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** What staff know about properties, tenants, vendors and invoicing lives in the app, shows up where work happens, and one person's work can be handed to another.

**Architecture:** Extend the existing layers: routes in `server/app.js` -> services -> `server/db/repos.js`. The property log is read from `activity` and `notes`, never stored separately. New React screens reuse design F parts. Lists are sent whole and filtered in the browser, as Requests already does.

**Tech Stack:** Node 24, node:sqlite, node:http, React 19, Vite 8. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-15-knowledge-phase-2-design.md`

## Global Constraints

- Runs with no key, no accounts and no `.env` file.
- Screens say "Vendor", never "Contractor". Stored values and code names (`contractors`, `contractorId`, hold reason `contractor`) stay.
- Note types: `property`, `tenant`, `vendor`, `invoicing`. Note length: 3 to 1000 characters.
- Triage behaviour does not change. Existing tests change only for wording and sample data.
- **No commits.** The user commits only when they ask. Each task ends with `npm test` passing.
- Dates and "now" come from `clock.now()`, never `Date.now()`, so Skip ahead works.

## Review Focus

- Reset demo data after notes, property changes and attached vendors exist: it works, with no foreign key error. (Task 1)
- A merged duplicate is not a job: it never counts in vendor jobs, past requests or "Fixed here before". (Task 2)
- Two people change the same fact: the last one wins, and the log still holds the earlier text. (Task 3)
- Mark as done with a vendor note when the request has no vendor: a clear message, and the request stays open. (Task 4)
- Search without accents: "canalizacoes" finds Canalizações Tejo. (Task 6)

## Files

| File | Holds |
|---|---|
| `server/db/schema.sql`, `connection.js`, `repos.js`, `seed.js` | Version 3, queries, sample data |
| `server/services/notes.js` (new) | Add, remove and shape notes |
| `server/services/properties.js` (new) | Property list, page, log, people, facts, vendor links |
| `server/services/vendors.js` (new) | Vendor list, page, add, edit |
| `server/services/handover.js` (new) | Move one person's work |
| `server/services/requests.js`, `server/app.js` | Knowledge on a request, note on close, routes |
| `web/src/Properties.jsx`, `PropertyPage.jsx`, `Vendors.jsx`, `notes.jsx` (new) | Screens, note list and Add note dialog |
| `web/src/{App,Requests,RequestPage,Dashboard,dialogs,skeletons,ui}.jsx`, `filters.js`, `format.js`, `styles.css` | Changes to existing screens |
| `tests/knowledge.test.js` (new), `tests/filters.test.js` | Tests |

---

### Task 1: Database and sample data

**Files:** Modify `server/db/schema.sql`, `connection.js`, `repos.js`, `seed.js`. Test: `tests/knowledge.test.js`.

**Produces:**
- `properties.main_staff_id`, `properties.backup_staff_id`: nullable, reference `staff`, `CHECK (main_staff_id <> backup_staff_id)`.
- `property_vendors (property_id, contractor_id)`, both the primary key.
- `notes.invoicing` (0/1, never 1 on a tenant note), `notes.removed_at`, `notes.removed_by`.
- `activity.request_id` becomes nullable, new `activity.property_id`, `CHECK` exactly one is set. New types: `people_changed`, `fact_changed`, `vendor_attached`, `vendor_detached`. `reason` holds the label: `Main person`, `Backup`, `Access`, `Shut-offs`, `Heating`.
- `repos.properties.update(id, patch)`, `repos.propertyVendors.{attach, detach, has}(propertyId, contractorId)`, `repos.contractors.update(id, patch)`, `repos.notes.{get, update}`.

- [x] **Step 1: Write the failing tests**

```js
test('sample data shows each kind of risk', async () => {
  const n = (sql) => app.db.prepare(sql).get().n;
  assert.equal(n('SELECT COUNT(*) n FROM properties WHERE main_staff_id IS NULL'), 0);
  assert.equal(n('SELECT COUNT(*) n FROM properties WHERE backup_staff_id IS NULL'), 10);
  assert.equal(n('SELECT COUNT(*) n FROM notes WHERE invoicing = 1'), 8);
  assert.ok(n("SELECT COUNT(DISTINCT property_id) n FROM requests WHERE status = 'closed'") >= 35);
});
test('a vendor is attached wherever it has done a job', async () => {
  assert.equal(app.db.prepare(`SELECT COUNT(*) n FROM requests r WHERE contractor_id IS NOT NULL AND property_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM property_vendors v WHERE v.property_id = r.property_id AND v.contractor_id = r.contractor_id)`).get().n, 0);
});
test('reset works after knowledge was added', async () => {
  // insert a property activity row, a removed note and a property_vendors row directly, then:
  assert.equal((await app.call('POST', '/api/demo/reset', { staff: ANA, body: {} })).status, 204);
});
```

- [x] **Step 2:** Run `node --test tests/knowledge.test.js`. Expected: FAIL, no such column.
- [x] **Step 3: Change the schema,** set `SCHEMA_VERSION = 3` and add the repository functions. Add `property_vendors` to the seed's delete list, before `contractors`.
- [x] **Step 4: Change the seed.**
  - Main: Ana for `LIS` and `OPO`, Javier for `MAD` and `VAL`, Carmen for three properties in each country. LIS-014 is Ana, with Javier as backup. Ten others have no backup.
  - `closed()` takes its vendor by the property's city, falling back to a general vendor in that country, and attaches it.
  - The history loop uses a step that does not share a factor with 49 (today `i * 7` reaches 7 properties). A second pass adds a request handled by the backup, or by Carmen when there is none, at about two thirds of them. Everything stays older than 30 days.
  - Eight invoicing notes: LIS-014 "Owner approves any work over €200", MAD-011 (existing text), Calor Madrid "Call-out fee €45" (split from "Ask for Sergio"), and five new ones in the same style.
- [x] **Step 5:** Run `npm test`. Expected: PASS. Fix counts in existing tests only where the sample data caused the change.

---

### Task 2: Property and vendor pages, read only

**Files:** Create `server/services/{notes,properties,vendors}.js`. Modify `repos.js`, `app.js`. Test: `tests/knowledge.test.js`.

**Consumes:** Task 1 columns and repositories. `requests.toItem(row, now)`, which `makeRequests` now also returns.

**Produces:**
- `makeNotes({ db, repos, clock })` with `shape(row)` -> `{ id, body, author: {id, name} | null, createdAt, vendor: {id, name} | null }`.
- `GET /api/properties` -> `[{ id, ref, address, city, country, tenants: [{id, fullName}], main, backup, vendors: [{id, name}], openRequests, missing: ['Access', ...], knownBy: {id, name} | null, nothingRecorded }]`. People are `{id, name} | null`.
- `GET /api/properties/:id` -> `{ id, ref, address, city, country, main, backup, accessInfo, shutoffInfo, heatingInfo, tenants: [{ id, fullName, phone, email, language, flag, pastRequests, notes }], vendors: [{ id, name, tradeLabel, phone, jobs, lastJobAt }], notes, invoicing, openRequests: [item], log }`
- Log entry: `{ key, kind: 'request' | 'note' | 'change', type, at, actor, request: {id, summary} | null, fromValue, toValue, reason, note: {body, about} | null }`, newest first. Note entries have type `note_added` or `note_removed`.
- `GET /api/vendors` -> `[{ id, name, trade, tradeLabel, cities, phone, email, properties, jobs, lastJobAt }]`
- `GET /api/vendors/:id` -> the same plus `{ notes, invoicing, removedNotes, attached: [{id, ref, address}], pastJobs: [{ id, summary, property, resolutionNote, handledBy, closedAt }] }`

Rules:
- A job or past request is closed and not merged. "Handled by" is the person in its `closed` activity.
- `knownBy`: the only person among those who finished a request there or wrote a note, not removed, about the property or its tenants. `nothingRecorded`: nobody did.
- The log includes request activity with an actor, plus `created`; never `classified` without an actor, `replied` or `duplicate_flagged`. It includes notes on the property and its tenants, and any note whose `source_request_id` is at this property.
- `invoicing` on a property: its own, then those of attached vendors with `vendor` set.

- [x] **Step 1: Write the failing tests**

```js
test('the property page gathers everything about LIS-014', async () => {
  const p = (await app.call('GET', `/api/properties/${app.propertyId('LIS-014')}`)).body;
  assert.deepEqual([p.main.name, p.backup.name, p.tenants[0].fullName], ['Ana Costa', 'Javier Ruiz', 'Marta Silva']);
  const fixa = p.vendors.find((v) => v.name === 'Fixa Lda');
  assert.equal(fixa.jobs, 2);
  assert.ok(p.notes.some((n) => /valve is stiff/.test(n.body)));
  assert.ok(p.invoicing.some((n) => /over €200/.test(n.body)));
  assert.equal(p.openRequests.length, 1);
  assert.deepEqual(p.log.map((e) => e.at), p.log.map((e) => e.at).toSorted().reverse());
  assert.ok(!p.log.some((e) => ['replied', 'duplicate_flagged'].includes(e.type)));
});
test('known by one person, nothing recorded', async () => {
  const list = (await app.call('GET', '/api/properties')).body;
  const known = list.filter((p) => p.knownBy).length, none = list.filter((p) => p.nothingRecorded).length;
  assert.ok(known >= 8 && known <= 18, `known ${known}`);
  assert.ok(none >= 3 && none <= 8, `none ${none}`);
  assert.ok(!list.some((p) => p.knownBy && p.nothingRecorded));
});
test('a merged duplicate is not a job');          // merge one with a vendor set: vendor jobs and tenant pastRequests do not change
test('a request moved to another property takes its log entries along');
test('the vendor page lists its past jobs, newest first'); // Fixa Lda: pastJobs[0].property.ref === 'LIS-014', handledBy.name === 'Ana Costa'
test('an unknown property or vendor is a 404 with a plain message'); // "That property does not exist"
```

- [x] **Step 2:** Run `node --test tests/knowledge.test.js`. Expected: FAIL with 404s.
- [x] **Step 3:** Implement the services and the four GET routes.
- [x] **Step 4:** Run `npm test`. Expected: PASS.

---

### Task 3: Changing knowledge

**Files:** Modify `server/services/{notes,properties,vendors}.js`, `app.js`. Test: `tests/knowledge.test.js`.

**Produces** (all need an acting staff member; all return the changed property or vendor, except notes):
- `PATCH /api/properties/:id` with any of `mainStaffId, backupStaffId, accessInfo, shutoffInfo, heatingInfo`. Facts: up to 1000 characters; empty text is stored as null.
- `POST /api/properties/:id/vendors` `{ vendorId }`, `DELETE /api/properties/:id/vendors/:vendorId`. Attaching twice changes nothing and logs nothing.
- `POST /api/notes` `{ type, body, propertyId?, tenantId?, vendorId? }` -> 201 and the note. `DELETE /api/notes/:id` -> 204.
- `POST /api/vendors`, `PATCH /api/vendors/:id` with `{ name, trade, cities, phone, email }`. `trade` is a category key.
- `notes.add({ type, body, propertyId, tenantId, vendorId, sourceRequestId }, actor)`: used by Task 4. It does not open its own transaction.
- `properties.attachVendor(propertyId, contractorId, actor)` -> `boolean`, true when it was new: used by Task 4. Same: no transaction.
- `mayMove(actor, personId)` in a new file, `server/domain/people.js`, -> `boolean`: nobody there yet, the person themselves, or a lead. `requests.update` uses it in place of its own check.

- [x] **Step 1: Write the failing tests**

```js
test('anyone can fill an empty place, only the person or a lead can replace someone', async () => {
  // property without backup: JAVIER sets himself as backup -> 200
  // LIS-014: JAVIER sets main to himself -> 403 "Only Ana Costa or a team lead can change this"
  // LIS-014: CARMEN sets main to CARMEN -> 200, log[0] is people_changed, Ana Costa -> Carmen López, reason 'Main person'
});
test('main and backup must be different people');       // 400, field backupStaffId
test('two edits of one fact: the last wins, the log keeps the first'); // log has fact_changed with fromValue === first text
test('attach twice logs once; detach keeps past jobs');
test('a note goes to the right place');                 // tenant note on the tenant, vendor note on the vendor, invoicing on either
test('an invoicing note on a tenant, or a note with no subject, is refused'); // 400
test('a removed note leaves the page and stays in the log with who removed it');
test('a vendor needs a name, trade, cities, and a phone or email');           // 400 "Add a phone number or an email"
```

- [x] **Step 2:** Run the file. Expected: the new tests FAIL.
- [x] **Step 3:** Implement, each change and its log entry in one `tx`.
- [x] **Step 4:** Run `npm test`. Expected: PASS, including the existing "only a lead can reassign" test.

---

### Task 4: Knowledge on requests

**Files:** Modify `server/services/requests.js`, `app.js`. Test: `tests/knowledge.test.js`.

**Consumes:** `notes.add`, `properties.attachVendor` (Task 3). `makeRequests` gets `notes` and `properties` passed in. To avoid a circle, `toItem` moves out of `makeRequests` to an exported function in `requests.js`.

**Produces:**
- `GET /api/requests/:id` gains `knowledge: null | { main, backup, accessInfo, shutoffInfo, heatingInfo, notes, tenantNotes, invoicing, vendorIds, fixedBefore }`. Null without a property. `invoicing` is the property's plus the chosen vendor's. `fixedBefore`: up to 3 `{ id, summary, resolutionNote, vendor, handledBy, closedAt }`.
- `POST /api/requests/:id/close` accepts `learned: { type, body }`. Invoicing here means the property's.

- [x] **Step 1: Write the failing tests**

```js
test('Marta\'s request shows what was fixed before', async () => {
  const r = await app.detail((await app.find('LIS-014')).id);
  assert.match(r.knowledge.heatingInfo, /Vaillant/);
  assert.equal(r.knowledge.fixedBefore.length, 2);
  assert.deepEqual([r.knowledge.fixedBefore[0].vendor.name, r.knowledge.fixedBefore[0].resolutionNote],
    ['Fixa Lda', 'Replaced thermocouple; valve is stiff']);
});
test('choosing a vendor attaches it once, removing it does not detach');
test('linking a property to a request with a vendor attaches the vendor there');
test('finishing with something learned saves a note linked to the request');   // in property notes and in the log
test('a vendor note without a vendor: 400, and the request stays open');       // "Choose a vendor on the request first"
test('something learned on a request with no property is refused');            // 400
```

- [x] **Step 2:** Run the file. Expected: FAIL.
- [x] **Step 3:** Implement. Check `learned` before the close transaction starts; save the note inside it.
- [x] **Step 4:** Run `npm test`. Expected: PASS.

---

### Task 5: Handover

**Files:** Create `server/services/handover.js`. Modify `app.js`. Test: `tests/knowledge.test.js`.

**Produces:** `POST /api/handover` `{ fromId, toId, requests: boolean, properties: boolean }` -> `{ requests, properties, noBackup }`: how many moved, and how many moved properties now lack a backup.

Rule per property: if `from` is main, `to` becomes main, and backup is emptied if it was `to`. If `from` is backup, `to` becomes backup, unless `to` is already main, then backup is emptied. Both columns are set in one UPDATE.

- [x] **Step 1: Write the failing tests**

```js
test('requests only: open work moves, finished work and properties stay');
test('properties: the new person takes each place, and is never both'); // no row with main = backup; LIS-014 becomes main Javier, backup null
test('only the person or a lead can hand over');                        // JAVIER for Ana -> 403; ANA -> 200; CARMEN -> 200
test('a failed handover changes nothing', async () => {
  // a trigger makes the last property update fail:
  app.db.exec("CREATE TRIGGER boom BEFORE UPDATE OF main_staff_id ON properties WHEN OLD.ref = 'OPO-034' BEGIN SELECT RAISE(ABORT, 'boom'); END");
  // handover with both ticked -> 500; Ana's open requests and properties are the same as before
});
test('the same person, or nothing ticked, is refused');                 // 400
```

- [x] **Step 2:** Run the file. Expected: FAIL with 404. Make sure Ana is main for OPO-034 in the seed.
- [x] **Step 3:** Implement in one `tx`. Log `assigned` on each request and `people_changed` on each property.
- [x] **Step 4:** Run `npm test`. Expected: PASS.

---

### Task 6: Properties and Vendors lists

**Files:** Create `web/src/Properties.jsx`, `web/src/Vendors.jsx`. Modify `App.jsx`, `Requests.jsx`, `filters.js`, `skeletons.jsx`, `ui.jsx`, `styles.css`. Test: `tests/filters.test.js`.

**Produces in `filters.js`:**
- `PROPERTY_SHOW`: `all`, `no_backup`, `missing`, `one_person`, `nothing`, labelled All, No backup, Missing details, Known by one person, Nothing recorded. Each has `test(p)`.
- `readPropertyFilters(query)` -> `{ show, person }`, `propertyLink({ show, person })`, `narrowProperties(items, { person }, search)`.
- `narrowVendors(items, trade, search)`.
- `readFilters` and `narrow` accept a staff ID as `who`.

- [x] **Step 1: Write the failing tests**

```js
test('who can be a staff member', () => {
  assert.equal(readFilters('who=2').who, '2');
  assert.equal(readFilters('who=x').who, 'me');
});
test('person means main or backup');
test('search ignores accents and covers vendor and tenant names'); // 'canalizacoes' finds a property with Canalizações Tejo
test('unknown values in the address fall back to everything');
```

- [x] **Step 2:** Run `node --test tests/filters.test.js`. Expected: FAIL.
- [x] **Step 3:** Implement the filters. Run again. Expected: PASS.
- [x] **Step 4: Build the screens.** Sidebar links Properties and Vendors after Requests. Header search works on both lists with its own placeholder. Person strip with counts and the open requests link. **Hand over** button, disabled with a reason when not allowed. Vendor table with trade filter and **Add vendor**. Skeletons for both. The Assignee filter on Requests lists staff by name.
- [x] **Step 5: Hand over dialog** as drawn in the spec: "open requests" ticked at first, "properties" not. Toast afterwards: "Moved 5 open requests and 28 properties to Javier Ruiz. 6 properties now have no backup."
- [x] **Step 6:** Run `npm test` and `npx vite build`. Expected: both succeed.

---

### Task 7: Property page and vendor page

**Files:** Create `web/src/PropertyPage.jsx`, `web/src/notes.jsx`. Modify `Vendors.jsx`, `App.jsx`, `format.js`, `filters.js`, `skeletons.jsx`, `styles.css`. Test: `tests/filters.test.js`.

**Produces:**
- `filterLog(log, { person, kind })` in `filters.js`; `logText(entry)` in `format.js`, which reuses `activityText` for request entries.
- `<NoteList notes now act />` with a remove button that asks first, and `<AddNote subject onClose act />` where `subject` is `{ property?, tenants?, vendor? }` and decides which types are offered.

- [x] **Step 1: Write the failing tests**

```js
test('the log can be narrowed to one person and one kind');
test('log sentences', () => {
  const ana = { id: 1, name: 'Ana Costa' };
  assert.equal(logText({ kind: 'change', type: 'people_changed', reason: 'Main person', fromValue: 'Ana Costa', toValue: 'Javier Ruiz', actor: ana }), 'Main person changed from Ana Costa to Javier Ruiz');
  assert.equal(logText({ kind: 'change', type: 'vendor_attached', toValue: 'Fixa Lda', actor: ana }), 'Vendor attached: Fixa Lda');
});
```

- [x] **Step 2:** Run. Expected: FAIL. Implement both functions. Run. Expected: PASS.
- [x] **Step 3: Build the property page** in the order drawn in the spec. Empty facts say "Not recorded yet". People dropdowns are disabled for someone who may not replace the current person. An unknown ID shows the server's message and a link back.
- [x] **Step 4: Build the vendor page,** with the edit dialog (shared with Add vendor) and a closed "Removed notes" section.
- [x] **Step 5:** Run `npm test` and `npx vite build`. Expected: both succeed.

---

### Task 8: Request page, Mark as done and wording

**Files:** Modify `RequestPage.jsx`, `dialogs.jsx`, `Dashboard.jsx`, `format.js`.

- [x] **Step 1: Property card:** link to the property page, main and backup, the three facts, notes, invoicing exceptions.
- [x] **Step 2: "Fixed here before" card** above Activity. Hidden when empty.
- [x] **Step 3: Vendor select:** two groups, "Attached to this property" and "Other vendors".
- [x] **Step 4: Mark as done:** optional "Anything the next person should know?" with the About choice (Property, Tenant, Vendor, Invoicing), following the spec's rules for when each is offered. Nothing is sent when the text is empty.
- [x] **Step 5: Wording.** Run `grep -rni "contractor" web/src`. Expected: only code names and stored values remain, no text a user sees.
- [x] **Step 6:** Run `npm test` and `npx vite build`. Expected: both succeed.

---

### Task 9: Check in the browser, README

**Files:** Modify `README.md`.

- [x] **Step 1:** Run the app on a spare port with a temporary database (`PORT=3100 DB_FILE=<temp>`), so the user's own `data.sqlite` is untouched.
- [x] **Step 2:** Do all 7 steps under "Done when" in the spec. Look at each new screen at desktop and phone width, with no console errors.
- [x] **Step 3:** Update the README: what the app covers now, the walkthrough (both problems, at most 10 minutes), the code map.
- [x] **Step 4:** Run `npm test`. Expected: PASS. Report what was checked and what was not, and ask before committing.
