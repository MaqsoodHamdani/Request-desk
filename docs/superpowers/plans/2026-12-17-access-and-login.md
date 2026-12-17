# Who sees what, and signing in: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Employees sign in and see only their share of the work; the leader sees everything.

**Architecture:** A session cookie replaces the `X-Staff-Id` header. One function, `access(staff, request)`, answers `change`, `read` or `none`. Every route that reads or writes a request goes through it. The screens only hide buttons; the server enforces everything.

**Tech Stack:** Node `node:http`, `node:sqlite`, `node:crypto`, React (Vite), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-17-access-and-login-design.md`

## Global Constraints

- No new dependencies. Hashing and tokens use `node:crypto`.
- Password: `LOGIN_PASSWORD` from `.env`, `demo` when unset. One password for every account.
- Demo accounts: `carmen@desk.test` (lead), `ana@desk.test`, `javier@desk.test` (coordinators).
- Cookie `session`: httpOnly, `SameSite=Lax`, `Path=/`, 12 hours. Only the SHA-256 hash of the token is stored.
- Wrong email or password: 401 "Email or password is wrong". After 5 failures for one email, 1 minute wait (429 "Too many tries. Wait a minute and try again").
- A request the person can't see: 404 "That request does not exist" (the existing message). Seen but read only: 403.
- Copy is plain words, as elsewhere in the app. Don't commit unless the user asks.

## Review Focus

1. **Reset demo data while signed in:** the person stays signed in (sessions keep `staff_id` without a foreign key, and reset doesn't clear them). Test in Task 1.
2. **Skipping the demo clock ahead a day:** must not sign anyone out, so session expiry uses real time, not the demo clock. Test in Task 1.
3. **A merged report or duplicate link pointing to a colleague's New request:** gives "not found" and must not crash the page. Test in Task 2 (API 404).
4. **Covering ends:** once the colleague is back, the cover loses their requests and alerts at once (worked out from the clock, nothing stored). Test in Task 3.
5. **Clearing alerts:** an employee can't clear alerts they can't see, even by sending their ids. Test in Task 3.

---

### Task 1: Sign in and sign out

**Files:**
- Modify: `server/db/schema.sql` (staff.email, sessions), `server/db/connection.js` (SCHEMA_VERSION 12), `server/db/seed.js` (STAFF emails), `server/db/repos.js` (staff.byEmail, sessions), `server/config.js` (loginPassword), `server/index.js` (pass config), `server/app.js` (routes, currentStaff)
- Create: `server/services/auth.js`
- Modify: `tests/helpers.js`; Test: `tests/auth.test.js`

**Interfaces:**
- Produces: `makeAuth({ repos, password }) → { login(email, password) → { token, staff }, staffFor(token) → staff|null, logout(token) }`
- Produces: `POST /api/login {email, password} → {id, name, role, email}` + Set-Cookie; `POST /api/logout`; `GET /api/me`
- Produces: test helper `call(method, path, { staff })`: `staff` = id → sends that person's cookie; `undefined` on GET → Carmen's cookie (old read tests keep seeing everything); `undefined`/`null` on writes → no cookie.

- [ ] **Step 1: Write the failing tests** in `tests/auth.test.js`:
  - `login with the right password sets a cookie and /api/me returns the person`: Ana → `me.body.role === 'coordinator'`.
  - `wrong password gives 401 and the 6th try waits`: 5 × wrong → 401; the 6th, even with the right password → 429.
  - `sign out ends the session`: after `POST /api/logout`, `GET /api/me` with the old cookie → 401.
  - `reset keeps you signed in`: after `POST /api/demo/reset`, `GET /api/me` → 200.
  - `skipping a day does not sign you out`: after `POST /api/demo/skip {hours: 24}`, `GET /api/me` → 200.
  - `no cookie gives 401 on reads too`: `GET /api/requests` with no cookie → 401; `GET /api/health` → 200.
- [ ] **Step 2:** Run `node --test tests/auth.test.js` → FAIL.
- [ ] **Step 3: Implement.**
  - Schema: `email TEXT NOT NULL UNIQUE` on staff; `sessions (token_hash TEXT PRIMARY KEY, staff_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`, with the expiry in epoch ms of real time and no foreign key, so a reset doesn't break it.
  - `auth.js`: the token is `randomBytes(32).toString('base64url')`; check the password with `timingSafeEqual` on SHA-256 digests (so lengths match); keep failures in a `Map` by lower-cased email; delete expired sessions on lookup.
  - `app.js`: parse `cookie` header; `currentStaff` reads the session. Every `/api/` route needs a person except `health`, `changes`, `login` and `inbound/:channel` (mark them `{ open: true }`). Remove the `X-Staff-Id` path.
  - Cookie on login: `session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`; logout: `Max-Age=0`.
  - Helper: log in as all three people once in `startApp`, keep their cookies.
- [ ] **Step 4:** Run `npm test` → all pass, the old tests included.

### Task 2: One rule for who sees and changes a request

**Files:**
- Create: `server/services/access.js`
- Modify: `server/services/requests.js` (list, get, update, merge), `server/app.js` (request routes)
- Test: `tests/access.test.js`

**Interfaces:**
- Consumes: `away.covers(staffId, otherId)`
- Produces: `makeAccess({ away }) → { access(staff, r) → 'change'|'read'|'none', mustRead(staff, r), mustChange(staff, r) }`. `r` is a repo request row (`assigneeId`, `status`).
- Produces: `requests.list(filters, staff)` returns only `change` items, with counts from those; `requests.get(id, staff)` adds `access: 'change'|'read'`.

The rule (in order): lead → `change`; own, covered, or open and unassigned → `change`; status `in_progress`, `waiting` or `closed` → `read`; otherwise `none`.

- [ ] **Step 1: Write the failing tests** in `tests/access.test.js`, against seed data (set the assignee by SQL to set up each case):
  - `an employee lists only their own, unassigned and covered requests`: Ana's `/api/requests?status=all` has no item assigned to Javier; Carmen's has them.
  - `a colleague's New request is not found`: Ana GET Javier's New request → 404.
  - `a colleague's in-progress, on-hold and closed requests are read only`: Ana GET → 200 with `access: 'read'`; PATCH `{status: 'in_progress'}` → 403.
  - `an employee takes an unassigned request`: Ana PATCH `{assigneeId: ANA}` → 200; then `{assigneeId: null}` → 200 (give back).
  - `an employee can't assign to someone else`: Ana PATCH an unassigned request `{assigneeId: JAVIER}` → 403 "Only the team lead can assign a request to someone else".
  - `the lead assigns anyone`: Carmen PATCH `{assigneeId: JAVIER}` → 200.
  - `merge needs change on both`: Ana merging a duplicate whose original is Javier's → 403.
- [ ] **Step 2:** Run `node --test tests/access.test.js` → FAIL.
- [ ] **Step 3: Implement.** `app.js` calls `access.mustChange(staff, repos.requests.get(id))` before every write route under `/api/requests/:id` (one guard, flagged `{ request: true }` on the route). In `requests.update`, a non-lead may only set `assigneeId` to `null` or to themselves. `merge` also calls `mustChange` on the original.
- [ ] **Step 4:** Run `npm test`. Fix old tests that relied on a coordinator assigning someone else (`tests/api.test.js:293-318`, `tests/away.test.js:70`) to match the spec, not the code.

### Task 3: Everything else that shows a request

**Files:**
- Modify: `server/services/alerts.js` (list, openCount, clear), `server/services/outbox.js` (list), `server/services/properties.js` (get: openRequests, log), `server/services/decisions.js` (list, by asker or `isFor`), `server/app.js` (`/activity`, `/status`, pass `staff`)
- Test: `tests/access.test.js` (more cases)

**Interfaces:**
- Consumes: `access(staff, r)` from Task 2.
- Produces: `alerts.list(staff)`, `alerts.openCount(staff)`, `alerts.clear(ids, staff)` keep only `change` requests; `properties.get(id, staff)` lists open requests that aren't `none` and drops log entries about `none` requests; `decisions.list(staff)`: the lead sees all, others see the ones they asked or that are sent to them; `outbox.list` and `/activity` drop rows about requests that aren't `change`. Rows with no request stay.

- [ ] **Step 1: Write the failing tests:**
  - `alerts follow the person`: after skipping 24 h, every alert Ana gets is on a request she can change; Carmen gets them all.
  - `clearing someone else's alert does nothing`: Ana clears Javier's alert id → `{cleared: 0}`.
  - `covering shows the colleague's work until they are back`: Javier is away and Ana covers → Ana lists Javier's requests; after `DELETE /api/staff/2/away` → she doesn't.
  - `property page shows a colleague's started work read only`: Ana sees Javier's in-progress request in `openRequests`, not his New one.
  - `decisions: an employee sees only their own`: Ana's `/api/decisions` contains no decision asked by Javier.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** `npm test` → all pass.

### Task 4: Sign-in page and sign out on the screens

**Files:**
- Create: `web/src/Login.jsx`
- Modify: `web/src/api.js` (no header; 401 fires `window` event `signed-out`), `web/src/App.jsx` (load `/me`; show `Login` while signed out; name and **Sign out** in place of the person dropdown), `web/src/styles.css`

- [ ] **Step 1:** `Login.jsx`: email and password fields, a **Sign in** button, error text from the API, and a small table listing the demo accounts and the password `demo`, as in the spec. After signing in, the page stays at the same address.
- [ ] **Step 2:** `App.jsx`: `me` comes from `/me`, joined with `/staff` for away and covers. The header shows the name and role with a **Sign out** button.
- [ ] **Step 3:** `npm run build` with no errors; in the browser: sign in as Ana, reload (still signed in), sign out (sign-in page shows), wrong password (message shows).

### Task 5: Employee controls on the screens

**Files:**
- Modify: `web/src/RequestPage.jsx`, `web/src/Requests.jsx`

- [ ] **Step 1:** Request page: `const canEdit = open && r.access === 'change'`. Every button, banner action and the Handle it card use `canEdit`. When `r.access === 'read'`, show the banner "Assigned to {name}, read only".
- [ ] **Step 2:** The assignee control: the lead keeps the menu; an employee gets **Assign to me** (unassigned) or **Give back** (theirs or covered), sending `assigneeId` `me.id` or `null`.
- [ ] **Step 3:** Requests page: an employee's Assignee filter offers Me, Anyone, Unassigned and the people they cover (`me.covers`), and no one else.
- [ ] **Step 4:** Build; in the browser as Ana: open a colleague's in-progress request from a property page (read only, no buttons); take an unassigned request; as Carmen: assign it to Javier.

### Task 6: Check everything

- [ ] `npm test`: everything passes.
- [ ] Browser run for each spec "Done when" line, as Carmen and as Ana.
- [ ] Update `README.md`: how to sign in, the demo accounts, `LOGIN_PASSWORD`.
