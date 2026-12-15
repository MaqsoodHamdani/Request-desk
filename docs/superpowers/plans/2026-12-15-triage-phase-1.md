# Triage Phase 1 Implementation Plan

> Built in one session by one implementer. Steps use checkboxes for tracking.

**Goal:** A simulated message goes through a real webhook, gets ranked, worked on, alerted on when late, and answered when done.

**Architecture:** Extend the existing Node + SQLite backend (routes -> services -> repositories, rules in `server/domain`). Add alerts, outbox and a demo clock as services. Add a React app in `web/`, built by Vite into `dist/` and served by the same server.

**Tech Stack:** Node 24, node:sqlite, node:http, React 19, Vite 8, Nodemailer 10.

**Spec:** `docs/superpowers/specs/2026-12-15-triage-phase-1-design.md`

## Global Constraints

- Runs with no key, no accounts and no `.env` file.
- Danger words always mean Emergency, even if AI disagrees.
- We add no names, phone numbers or addresses to what is sent to AI.
- Real email only goes to `REVIEWER_EMAIL`. Tenant replies are always simulated.
- Packages: react, react-dom, vite, @vitejs/plugin-react, nodemailer. Nothing else.

## Review Focus

- The same message ID arriving twice at the same moment: one request. (Task 1)
- A long message or a WhatsApp photo: never an error that loses the tenant's message or causes endless retries. (Task 1)
- The original is finished before its duplicate is merged: clear message, nothing lost. (Task 3)
- The mail server is down when a request is marked Done: the request stays Done, the Outbox shows Failed. (Task 4)
- Skip ahead pressed twice: no second alert or email for the same problem. (Task 4)

## Task 1: Webhook and idempotency

**Files:** `server/db/schema.sql`, `server/db/connection.js`, `server/db/repos.js`, `server/services/intake.js`, `server/providers/messaging/{index,whatsapp-format,whatsapp-mock,email-mock}.js`, `web/src/payloads.js`, `server/app.js`; test `tests/flow.test.js`

**Produces:** `messaging[channel] = { verify(req, raw), parseInbound(body) -> [{ channel, from, text, externalId }], send({ to, subject, text }) -> Promise<'simulated'|'sent'> }`; `intake.createFromMessage(msg) -> { requestId, repeated }`; `POST /api/inbound/:channel -> 200 { results }`

- [x] Database version check rebuilds an old demo database; unique index on (channel, external_id)
- [x] Tests: same ID twice, same ID at the same moment, photo message ignored, long message shortened, malformed body refused

## Task 2: AI ranking with fallback

**Files:** `server/providers/llm/*`, `server/services/triage.js`, `server/config.js`

**Produces:** `llm.analyse({ text, categories, levels, tenantFlagged, repeatIssue }) -> { level, category, summary, reason }`; `levelSource: 'model'`; `levelReason`

- [x] Order: danger words, then AI, then keyword score
- [x] Tests: AI sets the level, AI cannot lower a gas smell, every failure falls back to rules, a missing key never stops the app

## Task 3: Status, duplicates, Done

**Files:** `server/services/requests.js`, `server/services/duplicates.js`, `server/domain/{targets,weights}.js`, `server/domain/replies.js`

**Produces:** `PATCH { status: 'waiting', holdReason }`, `POST /api/requests/:id/{merge,not-duplicate,close}`

- [x] Only leaving New stops the "Not started" clock
- [x] Tests: hold needs a reason, merge keeps the higher priority, one reply per person, reply in the tenant's language

## Task 4: Alerts, outbox, email, demo clock

**Files:** `server/services/{alerts,outbox,clock}.js`, `server/providers/mail/{index,mock,smtp}.js`, `server/index.js`

**Produces:** `alerts.check({ notify })`, `outbox.add(msg)`, `outbox.flush()`, `clock.{now,skip,offset}`, `GET /api/{alerts,outbox,status,activity}`, `POST /api/demo/skip`

- [x] Tests: each alert type, one open alert per type, alerts clear, mail failure

## Task 5: React app

**Files:** `web/index.html`, `web/src/*`, `vite.config.js`, static serving in `server/app.js`

- [x] Queue, request page, Alerts, Outbox and dialogs, in design F
- [x] Run the whole reviewer walkthrough in a real browser and check screenshots

## Task 6: README

- [x] Setup, optional settings and the six walkthrough steps, checked from a clean copy
