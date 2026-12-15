# Request desk

A working prototype for property management firms in Portugal and Spain. Tenant messages arrive through a webhook, get ranked by urgency, and are followed until they are done. Late requests raise alerts.

This phase covers problem 4 of the brief, **triage degradation under load**: requests are handled by priority, not by who saw them first.

## Start it

You need [Node.js 24 or newer](https://nodejs.org). No accounts, keys or other setup.

```
npm install
npm start
```

Open http://localhost:3000. Sample data is created on the first start: 50 properties and 15 open requests.

## Walkthrough (about 5 minutes)

Use **Simulate message** in the sidebar. It plays the part of WhatsApp or email and posts to the app's real webhook.

1. **An emergency arrives.** Send "Há um cheiro forte a gás na cozinha". It becomes the most urgent request on the **Dashboard**, as an Emergency, and the request explains why.
2. **The same message arrives twice.** Click **Send again, same message ID**. The app ignores it: no second request.
3. **The same problem is reported again.** Send "Still no heating!!". It is marked as a possible duplicate. Open it from **Recent requests** on the Dashboard and click **Merge**.
4. **Work on it.** Click **Start work**, then set the status to **On hold: waiting for contractor**.
5. **It gets late.** Click **Skip ahead 1 day** twice. New alerts appear in **Alerts**, and their emails in **Outbox**.
6. **Finish one.** Send "No tenemos agua caliente desde ayer", open it and click **Mark as done**. The tenant gets a reply in Spanish, by email, the way they wrote. Both messages are in **Outbox**.

The **Dashboard** shows the whole team's work. **Requests** lists every request and starts with the ones assigned to you. Filter it by status, assignee, priority and the date a request arrived.

You can also write your own message in the simulator. **Reset demo data** starts over.

## Optional settings

Copy `.env.example` to `.env`, fill in what you want, and restart.

| Setting | What it does | Without it |
|---|---|---|
| `ANTHROPIC_API_KEY` | AI ranks every new message and explains why | Keyword rules rank them |
| `LLM_PROVIDER=mock` | Shows the AI step without a key, for the sample messages only | |
| `REVIEWER_EMAIL` and `SMTP_URL` | Sends you a real email when a request is late or done | Emails appear in Outbox, marked Simulated |

`SMTP_URL` is the mail account that does the sending. For Gmail, create an app password and use `smtps://you%40gmail.com:app-password@smtp.gmail.com`.

Replies to tenants are always simulated, so the demo can never message a stranger.

## How a request is ranked

1. **Danger words** (gas, fire, flooding and others, in English, Portuguese and Spanish) always mean Emergency. AI cannot lower it.
2. **AI** sets the priority, category and summary, and gives a reason.
3. **Keyword rules** take over when there is no key, or when AI fails or takes longer than 5 seconds.

Staff can change any priority with a reason. Every change is logged.

| Limit | Emergency | Urgent | Normal | Low |
|---|---|---|---|---|
| Start | 1 hour | 4 hours | 2 working days | 5 working days |
| On hold | 24 hours | 24 hours | 24 hours | 24 hours |
| Finish | 24 hours | 3 days | 7 days | 14 days |

## Where the mocks end

Each outside service sits behind a small interface, described at the top of its `index.js`. The rest of the app does not know whether a mock or the real service is behind it.

| Service | Folder | Now | To go live |
|---|---|---|---|
| WhatsApp, email from tenants | `server/providers/messaging` | Real message format and webhook, simulated sender | Add one file that checks the signature and sends replies |
| AI | `server/providers/llm` | Claude, a mock, or none | Set the key |
| Email to the reviewer | `server/providers/mail` | SMTP or a mock | Set the address and mail account |

## Code

```
server/domain      ranking rules and time limits, no database
server/services    what the app does: intake, triage, requests, alerts, outbox
server/providers   outside services, real and mock
server/db          SQLite schema, queries, sample data
web/src            React screens
tests              npm test
```

Data is kept in `data.sqlite`. To work on the code, run `npm run dev` and `npm run dev:web` side by side.
