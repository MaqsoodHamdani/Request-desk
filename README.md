# Request desk

A working prototype for property management firms in Portugal and Spain. It covers two problems from the brief, as one product:

- **Triage degradation under load (problem 4).** Tenant messages arrive through a webhook, get ranked by urgency, and are followed until they are done. Requests are handled by priority, not by who saw them first. Late ones raise alerts.
- **Knowledge concentrated in individuals (problem 2).** Each property has a page with its quirks, tenants, vendors, invoicing exceptions, people and a full log. That knowledge appears on the request being handled, and finishing a request adds to it. When someone is away or leaves, their work is handed over in one step.

## Start it

You need [Node.js 24 or newer](https://nodejs.org). No accounts, keys or other setup.

```
npm install
npm start
```

Open http://localhost:3000. Sample data is created on the first start: 50 properties, 12 vendors, 15 open requests and about 70 finished ones.

## Walkthrough (about 10 minutes)

### Part 1: requests in the right order

Use **Simulate message** in the sidebar. It plays the part of WhatsApp or email and posts to the app's real webhook.

1. **An emergency arrives.** Send "Há um cheiro forte a gás na cozinha". It becomes the most urgent request on the **Dashboard**, as an Emergency, and the request explains why.
2. **The same message arrives twice.** Click **Send again, same message ID**. The app ignores it: no second request.
3. **The same problem is reported again.** Send "Still no heating!!". It is marked as a possible duplicate. Open it from **Recent requests** on the Dashboard and click **Merge**.
4. **Work on it.** Click **Start work**, then set the status to **On hold: waiting for vendor**.
5. **It gets late.** Click **Skip ahead 1 day** twice. New alerts appear in **Alerts**, and their emails in **Outbox**.
6. **Finish one.** Send "No tenemos agua caliente desde ayer", open it and click **Mark as done**. The tenant gets a reply in Spanish, by email, the way they wrote. Both messages are in **Outbox**.

### Part 2: knowledge that stays when people leave

1. **See what is known.** Open **Requests**, set the assignee to **Anyone**, and open Marta Silva's request, "No heating since last night". **Fixed here before** shows that Fixa Lda repaired the same boiler three weeks ago. **Good to know** shows how to reset it and that the owner approves work over €200.
2. **Add to it while working.** Choose **Fixa Lda** as the vendor and click **Mark as done**. Say what was done, and under **Anything the next person should know?** write "Valve must be replaced next time".
3. **Find it later.** Click **Open property**. The note is under **Property quirks**, and the **Log** shows everything that happened there. Set its person filter to **Ana Costa** to see what Ana did.
4. **Know your vendors.** Click **Fixa Lda** to see what it is like to work with them, how they invoice, and their past jobs.
5. **Spot the risks.** Open **Properties**. **No backup**, **Known by one person** and **Nothing recorded** show where the firm depends on one person's memory.
6. **Hand over.** Set the person filter to **Ana Costa**. At the bottom left, switch to **Carmen López**, the team lead. Click **Hand over** and move Ana's open requests to Javier. For someone who is leaving, tick the properties too.

### Around the app

The **Dashboard** shows the whole team's work. **Requests** lists every request and starts with the ones assigned to you. Filter it by status, assignee, priority and the date a request arrived.

**Search** is at the right end of the filters on Requests, Properties, Vendors, Alerts and Outbox. Press `/` to jump to it.

- A tenant calls and gives only a number: search `912 345 678` on Requests. It is Marta Silva's, the open request is nobody's yet, and the blue line leads to it and to her two finished ones.
- Which homes have a gas boiler? Search `boiler` on Properties. It also looks in facts and notes, and shows where it found the word.
- Words can be in any order, without accents, and references can be typed as `lis014`. `#73` finds that request.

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

## How knowledge is kept

- A note is about a **property**, a **tenant**, a **vendor** or **invoicing**. It always shows who wrote it and when.
- Notes are not edited. A removed note leaves the page but stays on record, with who removed it.
- The log is not written by hand. It is read from what staff did and wrote.
- Each property has a main person and a backup. Anyone can fill an empty place. Only that person or a team lead can replace them or hand over their work.

## Where the mocks end

Each outside service sits behind a small interface, described at the top of its `index.js`. The rest of the app does not know whether a mock or the real service is behind it.

| Service | Folder | Now | To go live |
|---|---|---|---|
| WhatsApp, email from tenants | `server/providers/messaging` | Real message format and webhook, simulated sender | Add one file that checks the signature and sends replies |
| AI | `server/providers/llm` | Claude, a mock, or none | Set the key |
| Email to the reviewer | `server/providers/mail` | SMTP or a mock | Set the address and mail account |

Properties, tenants and vendors are sample data in the app's own database. All access to them goes through `server/db/repos.js`, which is where a firm's property system would connect.

## Code

```
server/domain      ranking rules and time limits, no database
server/services    what the app does: intake, triage, requests, alerts, outbox,
                   properties, vendors, notes, handover
server/providers   outside services, real and mock
server/db          SQLite schema, queries, sample data
web/src            React screens
tests              npm test
```

Data is kept in `data.sqlite`. To work on the code, run `npm run dev` and `npm run dev:web` side by side.
