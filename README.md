# Request desk

A working prototype for property management firms in Portugal and Spain. It addresses three of the four problems in the brief, as one product:

- **Triage degradation under load (4).** Tenant messages arrive through a webhook, are ranked by urgency, and are followed until done. Late ones raise alerts.
- **Knowledge concentrated in individuals (2).** Each property has a page with its quirks, tenants, vendors, invoicing exceptions and a full log. It shows on the request being handled, and finishing a request adds to it. Someone's work is covered or handed over in one step.
- **Decision concentration at leadership (1).** Rules set by the team lead answer the common decisions. The rest reach the lead with the facts and similar past decisions, and an answer can become a rule.
- **Busy and quiet seasons (additional context 1).** The firm runs on Standard, and on Peak in the busy season, which the team lead plans ahead. Staff scale with the work, so Normal, Urgent and Emergency jobs keep the same deadlines all year. At Peak, Low jobs may wait and staff can approve more spending on their own. Seasonal staff hand their work back after their last day, and each property records what it is used for.
- **Field capacity (additional context 2).** A scheduler plans the field team's days, counting the work and the drive. When a coordinator sends someone, it lists everyone who could go, how busy they are and what would move for each, with one recommended, and the coordinator confirms. Nobody waits for the team lead. Everyone in the office sees who is busy with what on **Field team**, which only shows; changes are made on each request. A small Low job waits until there is enough work in its area to be worth the drive. Fixed visits never move by themselves. A visit's length is learned from how long past ones took. Field staff sign in to their own visits, and both sides see each other's changes at once. When nobody has room, a vendor goes through the decision rules.

Why these three, the design for problem 3, the trade-offs and what a real firm would need are in the [scope document](docs/scope.md).

## Start it

You need [Node.js 24 or newer](https://nodejs.org). No accounts or keys.

```
npm install
npm start
```

Open http://localhost:3000 and sign in with an account below. The sign-in page lists them too. Every account uses the password `demo`.

Sample data is created on the first start: 50 properties, 12 vendors, 16 open requests, about 90 finished ones, 7 rules (one for Peak only), 25 decisions, a four-week Peak planned three weeks ahead, seasonal staff who leave when it ends, and a Lisbon field team of four with a full day of visits. **Reset demo data** in the sidebar starts over.

- Tests: `npm test` (about 10 seconds).
- Port 3000 taken: `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).
- `npm start` fails at `node:sqlite`: Node is older than 24.

## Who is who

| Account | Role | Sees and does |
|---|---|---|
| Carmen López, `carmen@desk.test` | Team lead | Every request and alert. Assigns unassigned work to anyone, answers decisions. Adds people and sets their first and last days on **Team**. Once a coordinator has a request it is locked to them: only they can give it back. |
| Ana Costa, `ana@desk.test`<br>Javier Ruiz, `javier@desk.test` | Coordinators | Their own requests, unassigned ones, and a colleague's while covering for them. Only whoever has a request changes it, asks for a decision on it or sends the field team. A colleague's request in progress, on hold or done shows read only on its property page. |
| Rui Santos, `rui@desk.test` | Seasonal coordinator | The same as a coordinator, until his last day, when the planned Peak ends (48 days after the sample data is created). After it he can't sign in, and work handed to him goes back. |
| Nuno Pires `nuno@field.test`, Marco Dias `marco@field.test` (seasonal), Inês Rocha `ines@field.test`, Paula Gomes `paula@field.test` | Field team, Lisbon | Their own visits for the week and nothing else. They mark when they are on site and done, and can send a visit back to the office. |

To switch, click **Sign out** (bottom left). A browser keeps one sign-in for all tabs, so open a private window to see two people side by side.

## Walkthrough

### The 10-minute demo

One pass through the three problems and both additional contexts. Click **Reset demo data** first. The password is `demo` for everyone.

1. **Triage.** Sign in as **Ana Costa**. Click **Simulate message** and send "Há um cheiro forte a gás na cozinha". It goes to the top of the **Dashboard** as an Emergency. Open it: **Why it is Emergency** names the danger word.
2. **Knowledge.** On **Requests**, set the assignee to **All**, open Marta Silva's "No heating since last night…" and click **Assign to me**. **Fixed here before** shows that Fixa Lda repaired the same boiler three weeks ago, and **Good to know** shows how to reset it.
3. **Knowledge kept.** Set the vendor to **Fixa Lda** and click **Mark as done**. Under **Anything the next person should know?** write "Valve must be replaced next time". Click **Open property**: the note is under **Property quirks**, where the next person finds it.
4. **Decisions.** Open "Water dripping under the kitchen sink", click **Assign to me**, then **Ask for a decision** for €120. A rule approves it at once, and Carmen is never asked.
5. **The field team (context 2).** Sign in as **Carmen López**. Click **Log a call or visit** and log "Water is pouring through the bathroom ceiling" at LIS-019. Nobody has it yet: click **Assign** and choose yourself. Under **Field team**, click **Assign someone**. Marco Dias is **Recommended** once his flexible inspection moves to Nuno Pires; fixed visits never move. Click **Confirm Marco Dias**. In a private window, sign in as `marco@field.test`: the flood is **Next up**.
6. **Busy and quiet seasons (context 1).** Open **Operating modes** and click **Plan a Peak** from today for two weeks: the header shows **Mode: Peak**, and **Repeat next year** plans the same weeks again. Open **Team** and click **Seasonal**: Rui Santos and Marco Dias have a last day, and work handed to them goes back the day after it.

### The full walkthrough

Parts 1 to 3 show the main product and take about 10 minutes. Parts 4 and 5 show the additional context, about 5 minutes each. Start again with **Reset demo data**.

Sign in as **Ana Costa**. **Simulate message** in the sidebar plays the part of WhatsApp or email and posts to the app's real webhook.

### 1. Requests in the right order

1. Send "Há um cheiro forte a gás na cozinha". It is the most urgent one on the **Dashboard**. Click **Assign to me**, then **Start work**: nothing starts without an owner. The team lead sees **Assign** there instead, with each employee and how much work they have. Open the request to see why it is ranked first.
2. Click **Send again, same message ID**. The app ignores it.
3. Send "Still no heating!!", from Marta Silva at LIS-014, and open it. It is marked as a possible duplicate of her open request "No heating since last night": same property, same problem. Click **Merge**.
4. Send "The washing machine at Rua da Prata 88 does not drain" and open it. The app suggests LIS-014 from the address. Click **Use LIS-014** and save. Send it again: the property is now found by itself.

### 2. Decisions that don't wait for the leader

1. On **Requests**, set the assignee to **All** and open "Water dripping under the kitchen sink". Nobody has it yet, so the page shows only **Assign to me**. Click it: the status, vendor, category, **Ask for a decision** and the field team appear. Only whoever has a request asks for a decision on it. Ask for €120. A rule approves it at once.
2. Open "No hot water since yesterday evening", click **Assign to me** and ask for €600. It goes to Carmen.
3. Sign in as **Carmen López** and open **Decisions**. The card shows the cost, invoicing exceptions and similar past decisions. Approve it, tick **Use this as a rule next time** and choose **Any property**.
4. Sign in as Ana again, open "El radiador del cuarto de invitados no calienta", click **Assign to me** and ask for €580. The new rule approves it.
5. Open Marta Silva's "No heating since last night", click **Assign to me** and ask for €250. At this property the owner must agree, so Ana records the answer with **Owner agreed**.
6. **Decisions** shows what share the team lead still answers, every answer rules gave (to check and take back), and every rule.

### 3. Knowledge that stays when people leave

1. On Marta Silva's request, **Fixed here before** shows that Fixa Lda repaired the same boiler three weeks ago. **Good to know** shows how to reset it.
2. Choose **Fixa Lda** as the vendor and click **Mark as done**. Under **Anything the next person should know?** write "Valve must be replaced next time". The tenant's reply is in **Outbox**.
3. Click **Open property**. The note is under **Property quirks**, and the **Log** shows everything that happened there. Under **Tenant**, **3 past requests** shows how each was fixed.
4. On **Properties**, set the person filter to **Ana Costa**, click **Mark as away** and choose the day after tomorrow. Sign in as **Javier Ruiz**: Ana's requests are in his lists. Click **Skip ahead 1 day** twice and sign in as Ana: everything is hers again, and the **Dashboard** shows what happened meanwhile.
5. Sign in as Carmen. On **Properties**, filter by Ana Costa, click **Hand over** and move her requests and properties to Javier.

### 4. Busy and quiet seasons

1. Still as Carmen, open **Operating modes**. The header shows **Mode: Standard**. **Coming switches** shows what the planned Peak changes for new requests, and the rule that starts with it.
2. Click **Plan a Peak**, from today for two weeks. The header now shows **Mode: Peak**. The season comes back every year: **Repeat next year** plans the same dates again.
3. Click **Log a call or visit** and log "The bathroom extractor fan is noisy" at LIS-044. The request shows **Arrived in Peak**. Click **Change priority** and set it to Low: at Peak a Low job may wait 10 working days instead of 5. Normal keeps its usual 2.
4. On the same request, click **Assign** and choose yourself (a logged call has no owner yet), then **Ask for a decision** and ask for €350. The Peak rule approves it at once. In Standard the limit is €200, so it would wait for the team lead.
5. On **Properties**, filter by Javier Ruiz, click **Hand over**, choose **Rui Santos** and tick the properties. **Operating modes** shows where each goes back after Rui's last day. Under **Seasonal staff**, set his last day to today and click **Skip ahead 1 day**: Javier has them back, and each property's log says why.
6. Open **Team** and click **Add a person**: a field person for maintenance in Lisbon north, with a last day at the end of the season. They show on **Field team** from their first day and sign in at once with the demo password. The bubbles above the table show **Coordinators**, **Field team**, **Seasonal** or **Left**, and the search finds a name, email or area. **Set last day** on a row opens a pop-up that makes anyone seasonal, field staff included; **Stays on** in it clears the date.
7. Open any property and click **Plan a use**: a holiday let until the end of next month. It shows on the property, on its requests, and on **Operating modes**.

### 5. A full day in the field

The skips above moved the clock past the sample day, so click **Reset demo data** first. A request you log is nobody's yet: before **Assign someone**, click **Assign** and choose yourself.

1. As Carmen, open **Field team**. Each person's day counts the work and the drive: from home to the first visit, between visits and back home. Fixed visits, such as a changeover before guests arrive, never move by themselves. The page only shows who is busy with what: coordinators see it too, and there are no buttons on it.
2. Click **Log a call or visit** and log "Water is pouring through the bathroom ceiling" at LIS-019. It is an Emergency. Under **Field team** on the request, click **Assign someone**. At the top, the pop-up gives the time the job should take, from how long past jobs of this kind took; you can change it. Below, **Who goes** lists everyone who could go, with their visits that day, their free time and the driving it adds. Marco Dias is **Recommended**: he fits once his yearly safety inspection moves to Nuno Pires, who has room, and the reason for each move is shown. Nothing is made or moved until you confirm.
3. Click **Confirm Marco Dias**. The visit is made and given to him, and the request is in progress. The inspection's log says it was rescheduled by the scheduler to make room, and who confirmed it. A coordinator does the same on their own requests: the team lead isn't asked.
4. In a private window, sign in as `marco@field.test`. His dashboard shows today's visits, work and driving, the week ahead day by day, and **Next up**: the flood, with the problem, the tenant's phone and how to get in. **From the office** shows the flood as new for him and the inspection as taken off. **My week** has each day's visits in the order he drives them. Click **On site**: the request page in the other window shows it within a second. On site is Marco's to mark; the office has no such button. Click **Done** and write what you did. **Can't make it**, before going or once there, sends a visit back with a reason: it waits for someone again, and the request's owner gets an alert. The request's owner can also click **Mark visit as done**, and Marco's page shows it.
5. Back as Carmen, assign an unassigned request to Ana from the **Assignee** list. It is now locked to her: Carmen's list is replaced by "Locked: Ana is handling it", because Ana may already have sent the field team. Only Ana can give it back. On a request's visit, **Change the plan** gives it to someone else or another day, with a reason, until 24 hours before a fixed window opens, or until 18:00 the evening before for other visits.
6. Log "The bathroom extractor fan is noisy" at LIS-044, click **Assign someone**. Nobody works in Lisbon north today, so the scheduler recommends Marco tomorrow, when he is there anyway. Confirm. On the request, the visit says until when **Change the plan** is open.
7. Click **Skip ahead 1 day** twice. Log "The bathroom extractor fan is noisy" at LIS-021, set it to Low with **Change priority** if it isn't already, and click **Assign someone**. Nobody is due in Lisbon north this week, so the scheduler suggests waiting: 45 minutes of work, the usual for this kind of job, isn't worth a drive of an hour and a half. It gives the last day the job can wait. Click **Wait for more work there**, and **Field team** shows it as **Hold**.
8. Log "The living room blind is stuck" at LIS-044, also Low, assign someone and confirm. On the LIS-021 request, click **Assign someone**: it is no longer held, and the scheduler recommends the same person, so one trip does both.

When nobody has room for a request's visit, **Assign someone** offers **Send a vendor**. The cost goes through the decision rules: up to €200 is approved at once, and more waits for the team lead. The vendor is final only once the cost is approved.

Last, click **Skip ahead 1 day**. Late requests and unanswered decisions appear in **Alerts**, and their emails in **Outbox**.

Also worth a look: search on every list (press `/`), **Add property**, **Mark as key property** on a property's page (as Carmen: its visit goes first among those due the same day with the same priority), and on **Properties** the homes that depend on one person's memory (**No backup**, **Known by one person**).

## AI and other settings

Everything above runs without any key. To change a setting, copy `.env.example` to `.env` and restart.

| Setting | With it | Without it |
|---|---|---|
| `ANTHROPIC_API_KEY` | AI ranks new messages, and applies rules the team lead wrote in plain words | Keyword rules rank messages. Rules by type and amount still apply |
| `LLM_PROVIDER=mock` | Shows the AI steps without a key: ranks the sample messages, and finds plain-word rules by shared words | |
| `REVIEWER_EMAIL`, `SMTP_URL` | A real email when a request is late or done | Emails appear in Outbox, marked Simulated |
| `LOGIN_PASSWORD` | The shared password | `demo` |
| `DEMO_MODE=0` | Hides Simulate, Skip ahead and Reset | |

Danger words (gas, fire, flooding and others, in English, Portuguese and Spanish) always mean Emergency, and AI cannot lower it. When AI fails or is slow, keyword rules take over. When the app is unsure, the request still gets the higher possible priority and is marked **Needs a check** for a person to confirm. AI never decides by itself: it only says which of the team lead's rules fits a question. With AI on (a key, or `LLM_PROVIDER=mock`), choose **Exception** on a request and ask "The tenant would like to paint the bedroom white. Is that all right?" A rule approves it. Ask about dark green instead, and it goes to Carmen: when a rule is on the right subject but doesn't clearly fit, a person decides.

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

Import the repository in Vercel and deploy. No settings are needed: `vercel.json` builds the screens and runs the server as one function (`api/index.js`). Vercel keeps the database in a temporary folder, so it goes back to the sample data whenever Vercel starts the app fresh, for example after a quiet spell. Under load Vercel may also run two copies of the app, each with its own data, so a change made in one may not show in the other. For the walkthrough, run it locally as above.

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
