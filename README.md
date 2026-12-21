# Request desk

A working prototype for property management firms in Portugal and Spain. It addresses three of the four problems in the brief, as one product:

- **Triage degradation under load (4).** Tenant messages arrive through a webhook, are ranked by urgency, and are followed until done. Late ones raise alerts.
- **Knowledge concentrated in individuals (2).** Each property has a page with its quirks, tenants, vendors, invoicing exceptions and a full log. It shows on the request being handled, and finishing a request adds to it. Someone's work is covered or handed over in one step.
- **Decision concentration at leadership (1).** Rules set by the team lead answer the common decisions. The rest reach the lead with the facts and similar past decisions, and an answer can become a rule.
- **Busy and quiet seasons (additional context).** The team lead plans Peak and Quiet periods. Staff scale with the work, so tenants are promised the same all year. At Peak, Low jobs may wait and rules can let staff approve more; when it is Quiet, spending control comes back. Seasonal staff hand their work back after their last day, and each property records what it is used for.
- **Field capacity (additional context).** The team lead plans the field team's day. Each person's day counts the work and the drive. When an emergency lands on a full day, the planner drafts which flexible visits move, and why. Small jobs wait for a day someone already works in their zone. Fixed visits move only with the team lead's reason, nothing changes until the team lead confirms, and when nobody has room a vendor goes through the decision rules.

Why these three, the design for problem 3, the trade-offs and what a real firm would need are in the [scope document](docs/scope.md).

## Start it

You need [Node.js 24 or newer](https://nodejs.org). No accounts or keys.

```
npm install
npm start
```

Open http://localhost:3000 and sign in with an account below. The sign-in page lists them too. Every account uses the password `demo`.

Sample data is created on the first start: 50 properties, 12 vendors, 16 open requests, about 90 finished ones, 8 rules (one for Peak, one for Quiet), 25 decisions, a seasonal coordinator, a quiet month planned three weeks ahead, and a Lisbon field team of four with a full day of visits. **Reset demo data** in the sidebar starts over.

- Tests: `npm test` (about 10 seconds).
- Port 3000 taken: `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).
- `npm start` fails at `node:sqlite`: Node is older than 24.

## Who is who

| Account | Role | Sees and does |
|---|---|---|
| Carmen López, `carmen@desk.test` | Team lead | Every request and alert. Assigns work to anyone, answers decisions. |
| Ana Costa, `ana@desk.test`<br>Javier Ruiz, `javier@desk.test` | Coordinators | Their own requests, unassigned ones, and a colleague's while covering for them. A colleague's request in progress, on hold or done shows read only on its property page. |
| Rui Santos, `rui@desk.test` | Seasonal coordinator | The same as a coordinator, until his last day (20 days after the sample data is created). After it he can't sign in, and work handed to him goes back. |
| Nuno Pires, Marco Dias (seasonal), Inês Rocha, Paula Gomes | Field team, Lisbon | They don't sign in. The team lead plans their day on **Field team**, and the office marks when they are on site and done. |

To switch, click **Sign out** (bottom left). A browser keeps one sign-in for all tabs, so open a private window to see two people side by side.

## Walkthrough (about 17 minutes)

Sign in as **Ana Costa**. **Simulate message** in the sidebar plays the part of WhatsApp or email and posts to the app's real webhook.

### 1. Requests in the right order

1. Send "Há um cheiro forte a gás na cozinha". It is the most urgent one on the **Dashboard**. Open it to see why.
2. Click **Send again, same message ID**. The app ignores it.
3. Send "Still no heating!!", from Marta Silva at LIS-014, and open it. It is marked as a possible duplicate of her open request "No heating since last night": same property, same problem. Click **Merge**.
4. Send "The washing machine at Rua da Prata 88 does not drain" and open it. The app suggests LIS-014 from the address. Click **Use LIS-014** and save. Send it again: the property is now found by itself.

### 2. Decisions that don't wait for the leader

1. On **Requests**, set the assignee to **All** and open "Water dripping under the kitchen sink". Click **Ask for a decision** and ask for €120. A rule approves it at once.
2. Open "No hot water since yesterday evening" and ask for €600. It goes to Carmen.
3. Sign in as **Carmen López** and open **Decisions**. The card shows the cost, invoicing exceptions and similar past decisions. Approve it, tick **Use this as a rule next time** and choose **Any property**.
4. Sign in as Ana again, open "El radiador del cuarto de invitados no calienta" and ask for €580. The new rule approves it.
5. Open Marta Silva's "No heating since last night" and ask for €250. At this property the owner must agree, so Ana records the answer with **Owner agreed**.
6. **Decisions** shows what share the team lead still answers, every answer rules gave (to check and take back), and every rule.

### 3. Knowledge that stays when people leave

1. On Marta Silva's request, **Fixed here before** shows that Fixa Lda repaired the same boiler three weeks ago. **Good to know** shows how to reset it.
2. Choose **Fixa Lda** as the vendor and click **Mark as done**. Under **Anything the next person should know?** write "Valve must be replaced next time". The tenant's reply is in **Outbox**.
3. Click **Open property**. The note is under **Property quirks**, and the **Log** shows everything that happened there. Under **Tenant**, **3 past requests** shows how each was fixed.
4. On **Properties**, set the person filter to **Ana Costa**, click **Mark as away** and choose the day after tomorrow. Sign in as **Javier Ruiz**: Ana's requests are in his lists. Click **Skip ahead 1 day** twice and sign in as Ana: everything is hers again, and the **Dashboard** shows what happened meanwhile.
5. Sign in as Carmen. On **Properties**, filter by Ana Costa, click **Hand over** and move her requests and properties to Javier.

### 4. Busy and quiet seasons

1. Still as Carmen, open **Operating modes**. The header shows **Standard**. **Coming switches** shows what the planned quiet month changes for new requests.
2. Click **Plan a period** and choose **Peak**, from today for two weeks. The header now shows **Peak**.
3. Click **Log a call or visit** and log "The bathroom extractor fan is noisy". It shows **Arrived in Peak**, and a Normal job keeps the usual deadline: staff scale with the work, so the promise to tenants doesn't change. Click **Change priority** and set it to Low: at Peak it may wait 10 working days instead of 5, until the rush is over. On **Decisions**, the team lead's share is now measured since Peak started, against the last Peak if there was one.
4. On **Properties**, filter by Javier Ruiz, click **Hand over**, choose **Rui Santos** and tick the properties. **Operating modes** shows where each goes back after Rui's last day. Under **Seasonal staff**, set his last day to today and click **Skip ahead 1 day**: Javier has them back, and each property's log says why.
5. Open any property and click **Plan a use**: a holiday let until the end of next month. It shows on the property, on its requests, and on **Operating modes**.

### 5. A full day in the field

The skips above moved the clock past the sample day, so click **Reset demo data** first.

1. As Carmen, open **Field team**. Each person's day counts the work and the drive: from home to the first visit, between visits and back home. Fixed visits, such as a changeover before guests arrive, never move.
2. Click **Log a call or visit** and log "Water is pouring through the bathroom ceiling" at LIS-019. It is an Emergency. Under **Field team** on the request, click **Send someone**, then **Send today**. The bell shows **Nobody sent**.
3. Open **Field team**. The draft gives the flood to Marco Dias, who works in that zone, and moves his yearly safety inspection to Nuno Pires, who has room. Each move gives its reason. Nothing has changed yet.
4. Click **Confirm**. The alert clears, and the moves are in the request's and properties' logs. On the request, click **On site**: otherwise **Nobody on site** is raised 2 hours after the flood came in.
5. Log "The bathroom extractor fan is noisy" at LIS-044 and click **Send someone**. Nobody works in Lisbon north today, so on **Field team** the draft waits until tomorrow, when Marco is there anyway, and still before it is due. Click **Confirm**.
6. On any fixed visit, click **Move**. It can change person or day, never its window, and only with a reason, which goes in the property's log. When nobody has room for a request's visit, the draft offers **Send a vendor**: the cost goes through the decision rules, so up to €200 is approved at once and more waits for the team lead.

Last, click **Skip ahead 1 day**. Late requests and unanswered decisions appear in **Alerts**, and their emails in **Outbox**.

Also worth a look: search on every list (press `/`), **Add property**, and on **Properties** the homes that depend on one person's memory (**No backup**, **Known by one person**).

## AI and other settings

Everything above runs without any key. To change a setting, copy `.env.example` to `.env` and restart.

| Setting | With it | Without it |
|---|---|---|
| `ANTHROPIC_API_KEY` | AI ranks new messages, and applies rules the team lead wrote in plain words | Keyword rules rank messages. Rules by type and amount still apply |
| `LLM_PROVIDER=mock` | Shows the AI steps without a key: ranks the sample messages, and finds plain-word rules by shared words | |
| `REVIEWER_EMAIL`, `SMTP_URL` | A real email when a request is late or done | Emails appear in Outbox, marked Simulated |
| `LOGIN_PASSWORD` | The shared password | `demo` |
| `DEMO_MODE=0` | Hides Simulate, Skip ahead and Reset | |

Danger words (gas, fire, flooding and others, in English, Portuguese and Spanish) always mean Emergency, and AI cannot lower it. When AI fails or is slow, keyword rules take over. When the app is unsure, the request still gets the higher possible priority and is marked **Needs a check** for a person to confirm. AI never decides by itself: it only says which of the team lead's rules fits a question. With AI on (a key, or `LLM_PROVIDER=mock`), choose **Exception** on a request and ask "The tenant would like to paint the bedroom white. Is that all right?" A rule approves it. Ask about dark green instead, and it goes to Carmen.

Replies to tenants are always simulated, so the demo can never message a stranger.

## Where the mocks end

Each outside service sits behind a small interface, described at the top of its `index.js`. The rest of the app does not know whether a mock or the real service is behind it.

| Service | Folder | Now | To go live |
|---|---|---|---|
| WhatsApp and email from tenants | `server/providers/messaging` | Real message formats and webhook, simulated sender | One file that checks the signature and sends replies |
| AI | `server/providers/llm` | Claude, a mock, or none | Set the key |
| Email to the reviewer | `server/providers/mail` | SMTP or a mock | Set the address and mail account |

Properties, tenants and vendors are sample data. All access to them goes through `server/db/repos.js`, which is where a firm's property system would connect.

## Deploy on Vercel

Import the repository in Vercel and deploy. No settings are needed: `vercel.json` builds the screens and runs the server as one function (`api/index.js`). Vercel keeps the database in a temporary folder, so it goes back to the sample data whenever Vercel starts the app fresh, for example after a quiet spell.

## Code

```
server/domain      ranking, time limits and decision rules, no database
server/services    what the app does: intake, triage, requests, decisions, knowledge, field team
server/providers   outside services, real and mock
server/db          SQLite schema, queries, sample data (data.sqlite)
web/src            React screens
tests              npm test
```

To work on the code, run `npm run dev` and `npm run dev:web` side by side.
