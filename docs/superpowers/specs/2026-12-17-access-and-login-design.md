# Request desk: who sees what, and signing in

Date: 2026-12-17. Status: written, not built.

## Why

Today anyone picks any person from a dropdown in the header, and the server trusts the `X-Staff-Id` header it sends. Everyone sees every request and every alert. The leader wants each employee to see and work only their own share, while the leader still sees the whole team. Showing a person only what is theirs needs to know who they are, so signing in comes with it.

## The words we use

- **Leader**: the team lead (`role = 'lead'`). Sees and changes everything.
- **Employee**: a coordinator (`role = 'coordinator'`).
- **Covering**: an employee covering for a colleague who is away (the away-and-back feature).

## Who sees what

An employee can see an **open** request when any one of these is true:

1. it is assigned to them;
2. it is unassigned, so they can take it with **Assign to me**;
3. it is assigned to a colleague they cover today.

A colleague's request that is **in progress**, **on hold** or **closed** is **read only** for them. It is listed only on the property page (open requests, past jobs, "fixed before"), never on their dashboard, Requests page or bell, and its page shows no buttons. The team knows what is being worked on at a property and how it was fixed before (problem #2).

Any other request, a colleague's **New** one (not started yet), does not exist for them: its link shows "Request not found" (404, not 403, so its existence stays hidden).

The leader sees everything.

| Place | Employee | Leader |
|---|---|---|
| Dashboard: numbers and cards | Their own, unassigned, covered | Everything |
| Requests page | The same; the "Assignee" filter offers only Me, Unassigned and the people they cover | Everything, filter by anyone |
| Request page | Can change theirs and covered ones; read only for a colleague's in-progress, on-hold or closed request | Everything |
| Bell and Alerts page | Alerts on their own, unassigned and covered requests only | All alerts |
| Property page: open requests and log | Theirs, unassigned, covered, plus a colleague's in-progress and on-hold ones (read only) | Everything |
| Property page: past jobs | Shared, read only | Shared |
| Decisions | Decisions they asked for | All (they answer them, as now) |
| Rules | Read | Add and remove |
| Properties, vendors, notes | Shared, as now | Shared |
| Messages to tenants (`/api/outbox`), team log (`/api/activity`) | Only those about requests they can see | Everything |

## Who can change what

| Action | Employee | Leader |
|---|---|---|
| Assign | **Assign to me** on an unassigned request; **Give back** (to unassigned) on their own | Anyone to anyone |
| Status, contractor, priority, category, close | Their own and covered requests | Any |
| Merge duplicates | Only when they can see both requests; otherwise the leader | Any |
| Away | Mark themselves away and pick who covers | Anyone |
| Start work | Assigns to them if unassigned (as now) | As now |

On the screens, an employee's assignee menu turns into one button: **Assign to me** on an unassigned request, **Give back** on their own. The dashboard cards' Start and assign buttons follow the same rule.

## Signing in

- **One sign-in page for everyone.** The account says whether the person is a leader or an employee.
- **Email and one shared password.** Each person types their own email. The password is the same for every account: `LOGIN_PASSWORD` in `.env`, `demo` if unset. The server compares it with `crypto.timingSafeEqual`. No per-person passwords yet.
- The sign-in page shows the demo accounts and the password, so the reviewer can switch roles without asking us:

  | Email | Role |
  |---|---|
  | `carmen@desk.test` | Leader |
  | `ana@desk.test` | Employee |
  | `javier@desk.test` | Employee |

- **Session:** a random 32-byte token in an httpOnly, `SameSite=Lax` cookie named `session`, lasting 12 hours. The `sessions` table stores only a SHA-256 hash of the token, with the staff id and the expiry.
- **Sign out** button in the header, in place of today's person dropdown. It deletes the session and shows the sign-in page.
- A wrong email or password gets one message: "Email or password is wrong". After 5 failures for one email, that email waits 1 minute (counted in memory, reset on restart).
- With no valid session, the API answers 401 and the app shows the sign-in page. Afterwards it goes back to the page the person had open.
- The WhatsApp/email webhook stays outside sign-in. It already checks its signature.

## Changes

**Database**
- `staff.email TEXT NOT NULL UNIQUE`; the seed adds the three emails above.
- New `sessions (token_hash TEXT PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), expires_at TEXT NOT NULL)`.
- Raise `SCHEMA_VERSION` so older demo databases are rebuilt.

**Server**
- `POST /api/login`, `POST /api/logout`, `GET /api/me`.
- `currentStaff` in `server/app.js` reads the session cookie. The `X-Staff-Id` header is dropped.
- **One place decides visibility:** a `canSee(staff, request)` check plus the matching SQL condition, used by the request list, the single request, alerts, the property page, outbox and activity. Each service gets the person passed in; no route filters on its own.
- `canSee` returns one of three answers: `change`, `read` (a colleague's in-progress, on-hold or closed request) or `none`. Lists, the dashboard and the bell include only `change`; the property page and the request page also show `read`.
- **One place decides changes:** a `canChange(staff, request, patch)` check called by the request routes before every write. It returns 404 when the person cannot see the request and 403 when they can see it but may not make that change, for example a read-only request or assigning someone else.
- Dashboard numbers come from the same filtered lists, so counts match lists.
- Live updates stay as they are: `/api/changes` gives only a revision number, and every refetch goes through the filtered routes.

**Web**
- New `Login.jsx`. `App.jsx` shows it while `/api/me` returns 401.
- The header shows the person's name and **Sign out**, in place of the dropdown.
- Employee view: the assignee control becomes **Assign to me** or **Give back**; the leader keeps the menu. Read-only request page for a colleague's in-progress, on-hold or closed request: no buttons, with a line saying "Assigned to Javier, read only".
- `api.js`: drop `getStaffId`/`setStaffId` and the header. A 401 shows the sign-in page.

**Tests**
- `tests/helpers.js` signs in and keeps the cookie, in place of sending `X-Staff-Id`, so existing tests change in one place.
- New checks, one each:
  - an employee gets 404 for a colleague's New request;
  - an employee can read a colleague's in-progress, on-hold and closed requests but gets 403 when changing them, and does not find them in their lists or bell;
  - an employee sees unassigned requests and can take them;
  - an employee cannot assign to someone else;
  - a covering employee sees the absent person's requests and alerts, and loses them when the colleague is back;
  - alerts for an employee contain only requests they can see;
  - wrong password gives 401, and the 6th try waits;
  - after sign-out the old cookie gets 401.

## Not in this phase

Per-person passwords, password reset, sign-up (the leader adds staff later), single sign-on, two-step sign-in, an admin page for accounts. These go in the scope document.

## Done when

- The leader signed in sees every request and alert, as today.
- Ana signed in never sees Javier's requests in her lists, dashboard numbers or bell.
- On a property page Ana sees Javier's in-progress, on-hold and closed requests, read only; his New ones stay hidden everywhere, the API included.
- Ana sees unassigned requests and can take them; she sees Javier's while covering for him, and they disappear when he is back.
- All tests pass, the old ones and the new checks.
