# Request desk, Phase 1: triage

Status: approved and built. Date: 2026-12-15.

Items marked **(proposed)** were filled in while writing this document. Everything else was agreed in conversation.

## Why

The assessment (Part_B.pdf) asks for a working prototype, not static mockups, that a reviewer can start within 5 minutes and demo in 5 to 10 minutes without our credentials. Phase 1 covers problem 4, "Triage degradation under load": requests must be handled by priority, not by who saw them first.

## Goals

- A simulated tenant message goes through a real webhook and lands in the queue, ranked, with the reason shown.
- The same message delivered twice creates one request.
- A second report of the same problem is flagged for staff to merge.
- Staff can see and change where each request stands.
- Late requests raise an alert in the app and by email.
- Finishing a request replies to the tenant on the channel they used, and emails the reviewer that it is done.
- Everything works without an API key or any outside account.

## Not in Phase 1

Live WhatsApp, real logins, problem 2 (knowledge), the Properties and Contractors pages, reopening a finished request, public holidays, and the scope document. The sidebar shows no links to pages that do not exist yet.

## Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| React, built with Vite, served by the existing Node server | Easy to extend and familiar to reviewers. Needs an install and a build step, and design F is rebuilt as components. | **Chosen by the user** |
| Plain HTML, CSS and JavaScript | Nothing to install, but more hand-written screen updates. | Not chosen |

The existing backend (Node, SQLite, ranking rules) stays and is extended.

## How a request moves

```
Simulator -> webhook -> message ID already seen? -> yes: return the existing request, create nothing
                                                 -> no:  AI (or keyword rules) ranks it
                                                         similar open request? -> flag it
                                                         -> queue

New -> In progress <-> On hold -> Done -> reply to the tenant
 |          |             |
 +----------+-------------+-- limit passed -> alert in the app + email
```

### 1. Intake

- `POST /api/inbound/whatsapp` accepts WhatsApp's own message format. `POST /api/inbound/email` accepts a simple email format: sender, subject, text, message ID.
- The simulator in the browser builds these messages and posts them to the webhook. Only the sender is simulated.
- The property comes from the sender: the phone number or email is looked up in the tenant list. AI is not used for this.
- An unknown sender gives a request with no property. If the message names a property code or a street and number we manage, the request page suggests it. Staff confirm it, because a wrong property is worse than none.
- When staff link an unknown sender, they can have the number or email remembered, so the next message goes straight to that property. The tenant list always wins over a remembered sender.
- Staff can change a wrong property. A tenant who doesn't live at the new one is taken off the request.
- The app records its own clock as the time received, so messages fit the demo clock. **(proposed)**
- WhatsApp messages that are not text, and delivery updates, are accepted and ignored. **(proposed)**

### 2. Same message twice (idempotency)

- Channel and message ID are stored with a unique rule in the database, so two copies arriving at the same moment still create one request.
- A repeat returns success and the existing request number. Returning an error would make a real sender retry.
- "Send again" in the simulator resends the last message with the same ID, and the app says it was ignored.

### 3. AI ranking with a fallback

- AI runs on every new message and returns three things: priority, category and how sure it is, from 0 to 100%. **(changed 2026-12-16)** It used to write a summary and a reason too. The user dropped them to save tokens. The title is now the start of the tenant's message. Accuracy stayed the same on 144 test messages.
- It receives the message text, the allowed categories, and two yes/no facts: "tenant flagged as vulnerable" and "same issue here in the last 30 days". We never add names, phone numbers or addresses, though a tenant may type them in the message. **(proposed)**
- Who sets the priority, in order:
  1. Danger words (gas, fire, flooding and so on) always mean Emergency.
  2. Otherwise, the AI's priority.
  3. If there is no key, or AI fails or takes over 5 seconds, the existing keyword score.
- Staff can change any priority with a reason.
- The request shows who set it: Safety rule, AI, Keyword rules, or a staff name.
- **Needs a check (added 2026-12-16).** A request is never held back. If no keyword matched and there is no AI answer, if AI is less than 70% sure, or if AI ranks it two or more levels below the keywords, it gets the higher priority and is marked "Needs a check". Staff confirm in one click or change it. Not checked within 1 hour raises an alert, except for emergencies, which already have to start within the hour.
- The keyword score is always calculated. It orders requests within the same priority. Among emergencies, danger to life (gas, carbon monoxide, fire, electric shock, someone trapped, hurt or threatened) comes before the score.
- The dashboard's **Most urgent** card only shows requests that nobody has started. **Late: needs attention** sits beside it and lists everything past a limit, started or not. Alerts can be cleared; this list can't.
- AI turns on when `ANTHROPIC_API_KEY` is set. The app always starts without one.
- The mock AI only knows the sample messages. It is for tests and for showing the AI step without a key.

### 4. Possible duplicates

- A new request is flagged when an open one has the same property and category. If the property is unknown, or the category is General, the sender must match instead. **(proposed)**
- The new request still appears in the queue, marked "Possible duplicate of #1048".
- **Merge** closes the new request, adds its message to the original, and shows "Reported 2 times". The original takes the higher of the two priorities. **(proposed)**
- **Not a duplicate** removes the flag. Both actions are recorded.

### 5. Status

| Status | Meaning | Needs |
|---|---|---|
| New | Nobody has started | |
| In progress | Someone is working on it | |
| On hold | Waiting | A reason: contractor, tenant or other |
| Done | Finished | A short note on what was done |

- Every change records who made it and when.
- The code keeps its current stored values (`waiting`, `closed`) and shows them as On hold and Done. **(proposed)**

### 6. Alerts

| Alert | Emergency | Urgent | Normal | Low |
|---|---|---|---|---|
| Not started | 1 hour | 4 hours | 2 working days | 5 working days |
| On hold too long | 24 hours | 24 hours | 24 hours | 24 hours |
| Not finished | 24 hours | 3 days | 7 days | 14 days |

- "Not started" means the status is still New. Assigning someone no longer stops this clock, which is a change to the current code. **(proposed)**
- Going on hold does not pause the "Not finished" clock. **(proposed)**
- A check runs every 30 seconds, and immediately after Skip ahead.
- A request has at most one open alert of each type, and each alert sends one email. An alert clears itself when the request moves on. Staff can also clear alerts by hand, one at a time (**Dismiss**) or together (**Clear all**): the request stays late, and the alert comes back only if another limit passes.
- The sample data starts with a few requests already late. Their alerts show in the app but are not emailed.
- The sidebar shows the number of open alerts. The Alerts page links to each request.

### 7. Outbox, email and replies

- Every outgoing message is saved and shown on an Outbox page, marked Simulated, Sent or Failed.
- The reviewer puts their address in `REVIEWER_EMAIL`. They get an email when a request raises an alert, and a "Request #1048 is done" email when one is finished, with a copy of the reply to the tenant.
- An address alone cannot send email; a mail account has to send it. Setting `SMTP_URL` as well delivers these emails for real. Without it, the same emails appear in the Outbox, marked Simulated.
- Real email only ever goes to `REVIEWER_EMAIL`.
- Replies to tenants are always simulated in Phase 1, so a demo can never message a stranger. **(proposed)**
- Marking a request Done shows a ready-written reply in the tenant's language (English, Portuguese or Spanish), which staff can edit. The internal note is never included.
- After a merge, everyone who reported the problem gets a reply.
- Requests logged by phone or in person get no automatic reply.
- If sending fails, the request stays Done and the failure shows in the Outbox.

### 8. Demo tools

- **Skip ahead** moves the app's clock forward by 1 hour or 1 day. The app shows when it is running ahead of real time.
- **Reset demo data** restores the sample data and the clock.

## Screens

Design F (`design/concepts/request-desk-f-white-blue-sidebar.html`) sets the look of every screen.

| Screen | Source |
|---|---|
| Queue, request page, New request, Change priority | Design F |
| Simulate message | Design F, plus typing your own message and Send again |
| Alerts, Outbox | New, in the same style |
| Put on hold, Mark as done, duplicate banner, Skip ahead | New, in the same style |

An open page asks once a second whether anything changed and then reads everything again, so new messages appear within about a second, also in other tabs. After an update of the app, an open page reloads itself.

## Technical notes

- Packages: `react`, `react-dom`, `vite`, `@vitejs/plugin-react` and `nodemailer`. No router, state or component libraries. **(proposed)**
- The reviewer runs `npm install`, then `npm start`, which builds the screens and starts one server on one port. Node 24 or newer is required.
- Channels, AI and email each sit behind one small interface, with the mock and the real version in separate files.
- The database layout changes, so an existing demo database is rebuilt on first start. It holds sample data only.

### Blocker: installing packages

npm on this machine points at a private company registry with an expired login, so nothing can be installed. The proposed fix is a `.npmrc` file in this project only, pointing at the public npm registry. The global setup is untouched. It also keeps private addresses out of the lockfile, which would otherwise break the reviewer's install.

## Done when

With no key and no accounts set up, a reviewer can:

1. Send the Portuguese gas message and see it at the top as an Emergency, with the reason.
2. Send it again and see that no second request was created.
3. Send a second "no heating" message for Marta Silva, see the duplicate flag, and merge it.
4. Move a request to In progress, then On hold with a reason.
5. Skip ahead one day and see new alerts in the app and emails in the Outbox.
6. Mark a request Done and see the reply in the tenant's language, plus the "done" email to the reviewer.

Also: with `REVIEWER_EMAIL` and `SMTP_URL` set, alert and "done" emails arrive in a real inbox; with a key set, requests show "Priority set by AI"; with a broken key, the same flow still works on keyword rules. Automated tests cover retries, AI fallback, duplicates, each alert type and replies, and the existing tests pass, updated where this document changes behaviour. A short README covers setup and these steps.
