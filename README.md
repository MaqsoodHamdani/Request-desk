# Request desk

A working prototype for property management firms in Portugal and Spain. It covers three problems from the brief, as one product:

- **Triage degradation under load (problem 4).** Tenant messages arrive through a webhook, get ranked by urgency, and are followed until they are done. Requests are handled by priority, not by who saw them first. Late ones raise alerts.
- **Knowledge concentrated in individuals (problem 2).** Each property has a page with its quirks, tenants, vendors, invoicing exceptions, people and a full log. That knowledge appears on the request being handled, and finishing a request adds to it. When someone is away or leaves, their work is handed over in one step.
- **Decision concentration at leadership (problem 1).** Staff ask for a decision from the request they are on. Rules set by the team lead answer the common ones. AI can read rules written in plain words, but it never decides by itself. The rest reach the team lead with the facts and similar past decisions, and an answer can become a rule.

## Start it

You need [Node.js 24 or newer](https://nodejs.org). No accounts, keys or other setup.

```
npm install
npm start
```

Open http://localhost:3000. Sample data is created on the first start: 50 properties, 12 vendors, 16 open requests, about 90 finished ones, 8 rules and 25 decisions.

## Walkthrough (about 10 minutes)

Sign in as **Ana Costa**, a coordinator: on the sign-in page, click her name under **Demo accounts** and then **Sign in**. Every account uses the password `demo`. To act as someone else, click **Sign out** (bottom left, beside the name) and sign in as them. A browser keeps one sign-in for every tab, so to see two people side by side, open the second one in a private window.

Who sees what:

- **Carmen López, the team lead,** sees every request and every alert, and assigns work to anyone.
- **Ana Costa and Javier Ruiz, coordinators,** see their own requests, the unassigned ones (which they can take with **Assign to me**), and a colleague's while they cover for them. A colleague's request that is in progress, on hold or done shows on its property page, read only. A colleague's new request shows nowhere.

### Part 1: requests in the right order (3 minutes)

Use **Simulate message** in the sidebar. It plays the part of WhatsApp or email and posts to the app's real webhook.

1. **An emergency arrives.** Send "Há um cheiro forte a gás na cozinha". On the **Dashboard** it is the most urgent one to start with, and it is also first under **New requests** just below. Open it to see why.
2. **The same message arrives twice.** Click **Send again, same message ID**. The app ignores it.
3. **The same problem is reported again.** Send "Still no heating!!" and open it. It is marked as a possible duplicate. Click **Merge**.
4. **The sender is unknown.** Send "The washing machine at Rua da Prata 88 does not drain" and open it. The app suggests LIS-014 from the address. Click **Use LIS-014** and save. Send it again: the number is now remembered, so the property is already there.

### Part 2: decisions that don't wait for the leader (4 minutes)

1. **A rule answers.** Open **Requests**, set the assignee to **Anyone**, and open "Water dripping under the kitchen sink". Click **Ask for a decision**, enter €120 and a question. It is approved at once, and the page names the rule.
2. **No rule fits.** Open "No hot water since yesterday evening" and ask for €600. It goes to Carmen López, the team lead.
3. **The leader answers once.** Sign in as **Carmen López** and open **Decisions**. Each card shows the cost, the invoicing exceptions and similar past decisions. Approve the €600 one, tick **Use this as a rule next time**, and choose **Any property**.
4. **The same question does not come back.** Sign in as **Ana Costa** again, open "El radiador del cuarto de invitados no calienta" and ask for €580. The new rule approves it.
5. **Some decisions belong to the owner.** Open Marta Silva's request, "No heating since last night", and ask for €250. At this property the owner must agree, so Ana records the owner's answer with **Owner agreed**.
6. **See the effect.** On **Decisions**, the line at the top shows what share the team lead still answers. **Answered by rules and AI** lists every answer the team lead didn't give, to check and take back if needed. **Rules** lists every rule and how often it was used.

**With AI on**, rules written in plain words work too. Set a key, or `LLM_PROVIDER=mock` to try it without one (see [Optional settings](#optional-settings)). On any open request with no decision waiting, choose **Exception** and ask:

- "The tenant would like to paint the bedroom white. Is that all right?" It is approved at once, and the page names the rule and how sure AI was.
- "The tenant wants to paint the bedroom dark green. Is that all right?" The rule asks for white, so it goes to Carmen.

Each answer AI gives also appears in the bell, so the team lead sees it. If a rule was used wrongly, click **Rule doesn't fit? Ask the team lead** under it. A team lead can take back any answer.

### Part 3: knowledge that stays when people leave (3 minutes)

1. **See what is known.** Go back to Marta Silva's request. **Fixed here before** shows that Fixa Lda repaired the same boiler three weeks ago. **Good to know** shows how to reset it.
2. **Add to it while working.** Choose **Fixa Lda** as the vendor and click **Mark as done**. Say what was done, and under **Anything the next person should know?** write "Valve must be replaced next time". The tenant's reply is in **Outbox**.
3. **Find it later.** Click **Open property**. The note is under **Property quirks**, and the **Log** shows everything that happened there, including the decision. Under **Tenant**, **3 past requests** lists what Marta reported before and how each was fixed.
4. **Cover a holiday.** Open **Properties**, set the person filter to **Ana Costa** and click **Mark as away**. Choose the day after tomorrow and save. Sign in as **Javier Ruiz**: Ana's requests are now in Javier's lists. Finish one, click **Skip ahead 1 day** twice and sign in as Ana again. Everything is Ana's again, and the **Dashboard** shows what happened meanwhile.
5. **Hand over for good.** Sign in as **Carmen López** (only the team lead hands requests to someone else). On **Properties**, set the person filter to **Ana Costa**, click **Hand over**, and move the open requests and properties to Javier. An owner's answer that Ana was to record moves with them.

Last, click **Skip ahead 1 day**. Late requests and unanswered decisions appear in **Alerts**, and their emails in **Outbox**.

### Around the app

The **Dashboard** shows the work you can see: the whole team's for the team lead. **Requests** lists those requests and starts with the ones assigned to you. Filter it by status, assignee, priority and the date a request arrived.

The button beside the name **Atlântico** shrinks the menu to icons. The moon in the header switches to dark mode. Both choices are kept in the browser.

**Search** is at the right end of the filters on Requests, Decisions, Properties, Vendors, Alerts and Outbox. Press `/` to jump to it.

- A tenant calls and gives only a number: search `912 345 678` on Requests. It is Marta Silva's, the open request is nobody's yet, and the blue line leads to it and to her two finished ones.
- Which homes have a gas boiler? Search `boiler` on Properties. It also looks in facts and notes, and shows where it found the word.
- Words can be in any order, without accents, and references can be typed as `lis014`. `#95` finds that request.
- Has this been decided before? Search `boiler` under **Decided** on Decisions.

**Add property** on Properties takes everything a property page shows: address, people, quirks, tenants, vendors and notes. A message from a new tenant's phone or email then finds the property by itself.

**Properties** also shows where the firm depends on one person's memory: **No backup**, **Known by one person** and **Nothing recorded**.

You can also write your own message in the simulator. **Reset demo data** starts over.

## Optional settings

Copy `.env.example` to `.env`, fill in what you want, and restart.

| Setting | What it does | Without it |
|---|---|---|
| `ANTHROPIC_API_KEY` | AI ranks every new message, and finds the plain-word rule that fits a decision. It says how sure it is | Keyword rules rank messages. Only rules by type and amount apply |
| `LLM_PROVIDER=mock` | Shows the AI steps without a key. It ranks only the sample messages, and finds rules by shared words | |
| `LOGIN_PASSWORD` | The password every account signs in with | `demo` |
| `REVIEWER_EMAIL` and `SMTP_URL` | Sends you a real email when a request is late or done | Emails appear in Outbox, marked Simulated |

`SMTP_URL` is the mail account that does the sending. For Gmail, create an app password and use `smtps://you%40gmail.com:app-password@smtp.gmail.com`.

Replies to tenants are always simulated, so the demo can never message a stranger.

## How a request is ranked

1. **Danger words** (gas, fire, flooding and others, in English, Portuguese and Spanish) always mean Emergency. AI cannot lower it.
2. **AI** sets the priority and category, and says how sure it is, from 0 to 100%. It returns nothing else, to keep it fast and cheap.
3. **Keyword rules** take over when there is no key, or when AI fails or takes longer than 5 seconds.

**When the app is not sure**, the request is still ranked at once, with the higher of the possible priorities, and marked **Needs a check**. That happens when:

- there is no AI answer and no keyword matched the message
- AI is less than 70% sure (`CONFIDENCE_LIMIT` in `server/domain/weights.js`)
- AI ranks it two or more levels below the keywords

The dashboard and the request list only say **Needs a check**. The request itself also shows how sure AI is and who set the priority.

Staff confirm the priority with one click or change it. Starting work or choosing a category also counts. If nobody checks it within 1 hour, an alert goes out.

Staff can change any priority with a reason. Every change is logged.

| Limit | Emergency | Urgent | Normal | Low |
|---|---|---|---|---|
| Start | 1 hour | 4 hours | 2 working days | 5 working days |
| Check an unsure priority | Not needed, see Start | 1 hour | 1 hour | 1 hour |
| On hold | 24 hours | 24 hours | 24 hours | 24 hours |
| Finish | 24 hours | 3 days | 7 days | 14 days |
| Answer a decision | 1 hour | 4 hours | 24 hours | 24 hours |

## How a decision is made

A decision is about **spending**, an **exception**, a **vendor conflict** or a **tenant dispute**. The team lead writes rules in two ways:

- **By type and amount**: one type, at one or all properties, for one or all categories, and for a range of amounts. These work without AI.
- **In plain words**: "Tenants may paint the walls if they use white". AI reads the question and picks the rule that fits.

| The rule says | What happens |
|---|---|
| Approve automatically | Approved at once. By type and amount: only for spending, and only up to an amount. |
| Staff follow the rule | The answer is the rule's own words, shown at once. Only for rules in plain words. |
| Owner must agree | The property's main person or backup asks the owner and records the answer. No other rule can skip this. |
| Team lead decides, or no rule fits | The team lead answers. |

- Only the team lead answers decisions. Main persons and backups only pass on what the owner said.
- The order is: the owner's rules, rules in plain words, rules by type and amount, then the team lead.
- AI returns only which rule fits and how sure it is. Below 70%, or when a condition of the rule is broken or not mentioned, the rule is not used. If no rule by type and amount fits either, the team lead answers.
- The app checks amounts, not AI. A cost on any type of decision follows the spending rules, unless the plain-word rule names its own limit.
- If AI is off, fails or takes longer than 10 seconds, only the rules by type and amount apply.
- The tenant's name, email addresses and phone numbers are taken out of the question before AI reads it.
- The person who asked can send a rule's answer on to the team lead. A team lead can take back any answer. The log keeps both.
- Among rules by type and amount, the most specific wins, and a new one replaces an older one for the same case.
- The cost is always the total for the request, so a job can't be split to stay under a limit. After a decline, no later spending on that request is approved automatically.
- Rules never decline anything. Only the team lead changes rules.
- The app does not stop anyone from going ahead without asking.

Each decision keeps the facts as they were, the answer and the reason. **Similar decisions** uses them today. Later, AI could use the same records to suggest an answer. That is not built.

## How knowledge is kept

- A note is about a **property**, a **tenant**, a **vendor** or **invoicing**. It always shows who wrote it and when.
- Someone who is **away** keeps their work. A colleague covers: sees their requests and new ones at their properties, and records an owner's answer waiting for them. When the team lead is away, the cover answers the decisions, except a question the cover asked. On the first day back it all returns by itself.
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
server/domain      ranking rules, time limits and decision rules, no database
server/services    what the app does: intake, triage, requests, alerts, outbox,
                   properties, vendors, notes, handover, away, decisions
server/providers   outside services, real and mock
server/db          SQLite schema, queries, sample data
web/src            React screens
tests              npm test
```

Data is kept in `data.sqlite`. To work on the code, run `npm run dev` and `npm run dev:web` side by side.
