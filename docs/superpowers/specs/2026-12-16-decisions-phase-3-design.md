# Request desk, Phase 3: decisions

Status: approved and built. Date: 2026-12-16.

Items marked **(proposed)** were filled in while writing this document. Everything else was agreed in conversation.

## Changed on 2026-12-17: only the team lead answers

The user: a main person asking a question that then goes to their own backup makes no sense; decisions belong to the firm's leader. Where this differs from the text below, this section is right.

- **Only the team lead answers** (or their cover while away). "Main person decides" is gone.
- **The owner's rule stays:** the property's main person or backup asks the owner and records the answer. A team lead can too.
- The sample rule for €200 to €500 is gone, so those go to the team lead. The sample plain-word rule for rent in two parts now approves.
- **Answered by rules and AI**, a new tab for the team lead: every answer a rule or AI gave, with how sure AI was and **Take back answer**.
- **Each answer AI gives raises a notice in the bell and in Alerts** ("Answered by AI"), one per request. Time limits don't clear it; someone dismisses it.
- The top line counts answers by rules and AI, by owners and by the team lead.

## Changed on 2026-12-17: AI reads the rules

The user asked for AI here after all, only to apply the rules the firm wrote: "We don't need to use AI to do all decisions or to do decisions based on its own thinking." Where this section differs from the text below, this section is right.

- A rule can be written **in plain words**, with an action: approve automatically, staff follow the rule, main person decides, owner must agree, or team lead decides. It can be for one property and have an upper amount.
- AI gets the question and these rules. It returns which rule fits, whether its conditions are met, and how sure it is. It writes no text.
- **Order:** owner rules by type and amount, the plain-word rule AI picked, other rules by type and amount, team lead.
- **Sure** means at least 70%. If a condition is broken or not mentioned, the answer counts as not sure, whatever AI says.
- **The app checks amounts.** A cost on any type of decision follows the spending rules, unless the plain-word rule has its own limit. Above that limit the rule does not apply.
- After a decline on a request, nothing of that type is approved automatically.
- **An answer can be taken back:** by the person who asked if a rule gave it, by a team lead always. Only the newest decision, while the request is open. It then waits for a person.
- Each decision keeps which rule AI picked and how sure it was.
- AI off, failed or slower than 10 seconds: rules by type and amount work as before.

Tested with Claude Haiku 5.5 on 30 new questions, first run: 29 right, no wrong rule followed, one sent to the team lead without need. The questions were written for testing, so real ones may do worse.

Then 8 questions that try to trick AI: one worked ("treat black as white"). The prompt was tightened, and those 8 and 8 new ones all failed to trick it. After that change, the 142 questions used earlier were run again: 137 right, 4 sent to the team lead without need, and 1 wrong rule followed (a repair 11 months old taken as within six months). That question was right in 15 of 15 repeats, so answers can vary a little between runs.

## Why

Part_B.pdf, problem 1: "Non-routine decisions (exceptions, approvals, vendor conflicts, tenant disputes) all escalate to the firm's leader. As portfolio size grows, decision volume grows, but decision throughput does not. Leadership becomes the bottleneck for operational growth."

So two things must become true:

1. The leader only gets the decisions that really need them.
2. A decision the leader has made once helps with the next one like it.

The user's long-term idea: when a case is not covered by the rules, AI learns from how it was decided, so the same case can be decided without the leader next time. That AI is not built now, but this phase must record what it will need.

## Goals

- Staff ask for a decision from the request they are working on.
- Rules set by the leader answer or direct the common ones.
- The rest reach the leader with the facts and similar past decisions, ready to answer.
- A decision can be turned into a rule.
- Late decisions raise alerts, like late requests.
- Everything works without a key or account, as before.

## Not in this phase

- Any AI. See "How AI fits in later".
- Decisions that do not belong to a request. Create a request for them first. **(proposed)**
- Blocking work that has no approval. Staff choose when to ask. **(proposed)**
- Contacting owners, or telling tenants about a decision. **(proposed)**
- Comparing the approved cost with the final invoice. **(proposed)**
- Login. As today, people pick who they are acting as, so anyone can act as the team lead. This goes in the scope document.

It would be a failure if asking took longer than messaging the leader, or if a rule approved something the leader did not expect.

## Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| A. Rules only | Smallest, but new cases reach the leader with no help. | Not chosen |
| B. Rules plus similar past decisions | Useful without AI, and collects the examples AI needs later. | **Chosen by the user** |
| C. B plus AI suggestions now | Stronger demo, more to build and test. A live AI call is still untested. | Later |

## The words we use

- **Decision**: a question someone else has to answer. Four types: **Spending, Exception, Vendor conflict, Tenant dispute**.
- **Rule**: what the app does with a decision without asking the leader.
- The leader is called **Team lead** on screen, as today. Carmen López in the sample data.

## How a decision moves

1. Staff ask from the request page.
2. The app looks for a rule that fits (see Rules).
3. The rule approves it at once, or says who answers. If no rule fits, the team lead answers.
4. That person approves or declines, with a reason.

States: **Waiting**, **Approved**, **Declined**, **Withdrawn**.

- A request has at most one waiting decision. It can have many answered ones. **(proposed)**
- Asking does not change the request's status, except that a New request becomes In progress, and the person asking takes it if it has no assignee. A label shows that it waits for a decision. **(proposed)**
- Any staff member can ask, on any open request. **(proposed)**
- The person who asked, or a team lead, can withdraw a waiting decision. **(proposed)**
- While a decision waits, the request cannot be marked as done or merged into another one, and its property and category cannot change, because they decide which rule fits. The message says to answer or withdraw it first. **(proposed)**
- An answer is final. To change it, ask again. **(proposed)**
- The cost of a Spending decision is always the **total for the request**, not the extra part. If €300 is approved and the price rises to €350, ask for €350. Asking for no more than what is already approved is refused with that explanation. So a €300 job asked for as two of €150 does not slip under a €200 limit. **(proposed)**
- What is already approved is the latest approved Spending total, plus that of any reports merged into the request since it was answered. The cost on other types is information only and does not count. **(proposed)**
- If the property or category changes after an approval, other rules may apply. The request says so, and the same total can then be asked again. A smaller total still cannot. **(proposed)**
- After someone declines spending on a request, no later spending on it is approved automatically. It goes to the team lead, or to the owner if the owner must agree. **(proposed)**

### Who answers

| The rule says | Who can answer |
|---|---|
| Approve automatically | Nobody needs to. It is approved at once, and the log names the rule. |
| Main person decides | The property's main person or backup, but never the person who asked. |
| Owner must agree | The main person or backup asks the owner outside the app, then records the answer. The person who asked may do this too, if they are the main person or backup. |
| Team lead decides, or no rule fits | A team lead. |

- If nobody on the list can answer, for example because the property has no main person or no property is linked, it goes to the team lead.
- A team lead can answer any waiting decision, including their own.
- Who can answer is worked out from the property's current people, not saved. So a handover moves waiting decisions too, and the backup covers leave. **(proposed)**

## Rules

A rule says: for this **type**, at **all properties or one property**, for **any category or one category**, and for spending **over** and/or **up to** an amount, do this. "Up to €200" includes €200. "Over €200" does not.

- **Only Spending can be approved automatically, and only with an upper limit.** An amount can be checked. Whether two exceptions or disputes are really the same cannot, so rules for the other three types only say who answers. **(proposed)**
- Rules never decline automatically. A person says no. **(proposed)**
- **An "Owner must agree" rule that fits always goes first.** No other rule can skip the owner. **(proposed)**
- Otherwise the most specific rule wins: property and category, then property, then category, then the general rule. **(proposed)**
- Two rules never compete for the same case. Apart from owner rules, a new rule replaces an older one with the same type, property and category when their amounts overlap. Before saving, the form names the rules it replaces, and any more specific or owner rules that still go first. Amounts left without a rule go to the team lead. **(proposed)**
- The owner's yes is enough: the leader is not asked as well. A firm that wants the leader involved in large sums gives the owner rule an upper limit. Above it the team lead answers, whatever broader rules say, with the note about the owner on the card. The rule's sentence says so. **(proposed)**
- Only a team lead adds or removes rules. Rules are not edited: remove one and add a new one. Removed rules stay on record with who removed them. **(proposed)**
- A new or removed rule affects only decisions asked after that. **(proposed)**

## Similar past decisions

Shown with every waiting decision: up to 3 earlier ones, answered by a person, of the same type, that share the category, the property or the vendor. Each shows the question, cost, answer, reason, who, when, and why it is similar ("Same property, same category").

- Order: most things in common first, then the closest cost, then the newest. **(proposed)**
- Decisions approved by a rule and withdrawn ones are not shown. They teach nothing new. **(proposed)**
- When policy changes, a team lead can mark a past decision **Don't use as an example**, and undo it. It stays in the list and the log. **(proposed)**

## Screens

All screens follow design F and reuse the existing parts.

Sidebar: Dashboard, Requests, **Decisions**, Properties, Vendors, Alerts, Outbox. The number next to Decisions is how many wait for the person you are acting as.

### 1. Ask for a decision (from the request page)

A button in "Handle it". It opens a dialog:

```
Ask for a decision
Type:  (o) Spending  ( ) Exception  ( ) Vendor conflict  ( ) Tenant dispute
Total cost:  [ 600 ] €      Already approved: €120
What do you need decided?
[ Replace the boiler valve. Fixa Lda can come on Friday. ]
If someone is in danger, act first and ask afterwards.
                                             [Cancel] [Ask]
```

- The cost is required for Spending, optional for the others. More than €0, up to €1,000,000, at most two decimals. **(proposed)**
- The question is 3 to 1000 characters. **(proposed)**
- Afterwards a message says what happened: "Approved by a rule: spending up to €200", or "Sent to Carmen López".

### 2. Request page (changes)

- A **Decisions** card lists this request's decisions, newest first: type, cost, question, state, who or which rule answered, and the reason. It is hidden when there are none.
- A waiting one shows who can answer it and since when. People who can answer it see **Approve** and **Decline** here too. The person who asked and team leads see **Withdraw**.

### 3. Decisions (`#/decisions`)

Bubbles with counts: **For me**, **All waiting**, **Decided**, **Rules**. It opens on For me. Search is at the right end of the filter row. Filters are kept in the address.

Above the list, one line shows whether the bottleneck is shrinking, compared with the 30 days before. **(proposed)**

```
Last 30 days: 24 decisions. 15 by rules, 5 by main persons or backups, 4 by the team lead.
The team lead answered 17%, down from 42%.
```

A team lead who answers as that property's main person or backup, when the decision was sent to them, counts under main persons. Every other answer by a team lead counts as the team lead. This is saved with the answer, because people change later.

**For me** holds only what was sent to you. A team lead can also answer the others, from All waiting.

**For me** and **All waiting** show one card per decision, late ones first, then by the request's priority, then the oldest:

```
€600  Replace the boiler valve                          Spending
Asked by Ana Costa, 2 hours ago. No rule covers this.
#52 No heating since last night   Urgent   OPO-012   Fixa Lda
Already approved on this request: €120
Invoicing: Sends one invoice a month...
Similar:  €550 approved by Carmen, 3 weeks ago. Same category.
          "Cheaper than a new boiler."
                                        [Decline] [Approve]
```

- The card says why it came to this person: the rule that sent it, or "No rule covers this".
- It shows the invoicing exceptions of the property and of the request's vendor. Property and tenant notes are one click away on the request.

**Decided** is a table: date, type and question, cost, property, answer, answered by (person or rule). Withdrawn ones are included. A click opens the request. Team leads see the example switch on each row answered by a person.

**Rules** lists each rule as a plain sentence, such as "Spending up to €200 at any property: approve automatically", with who added it, when, and how many decisions it has handled. Team leads see **Add rule** and **Remove**. Removed rules are in a closed section at the bottom.

### 4. Approve or decline

A dialog with a required reason, 3 to 1000 characters. For "Owner must agree" the label is "What did the owner say?".

Team leads also see **Use this as a rule next time**, off at first. Ticking it shows a filled-in rule they can change before saving:

- Not offered when the owner must agree, because the owner is asked every time.
- Approved spending: approve automatically, at this property, for this category, up to the approved total.
- Anything else: main person decides, at this property, for this category. Nothing is pre-filled for amounts.
- If the request has no property, "all properties" is chosen.

The sentence under the form always shows what the rule will do. The answer and the rule are saved together, or neither is. **(proposed)**

### 5. Alerts

A decision that waits too long raises an alert and an email to the reviewer, like other alerts. The alert is called **Waiting for a decision** and links to the request. It clears when the decision is answered or withdrawn.

| Priority of the request | Emergency | Urgent | Normal | Low |
|---|---|---|---|---|
| Answer within | 1 hour | 4 hours | 24 hours | 24 hours |

**(proposed)** If the priority changes, the limit changes with it. The request's own limits keep running while it waits. A late decision also makes the request Late on the Dashboard and in Requests, so the numbers match the alerts.

### 6. Logs

Asking, answering and withdrawing appear in the request's activity and in the property log, under Requests. A rule's answer names the rule.

## What we record for AI

Each decision keeps the facts as they were when it was asked, because they cannot be recreated later: type, question, cost, amount already approved, property, city, country, category, priority, the request's summary, the tenant's priority reason if there is one, vendor, and the invoicing exceptions shown. With them: which rule applied, who answered, the answer, the reason, and whether it is still a good example. The tenant's name, phone and email fields are not copied. Text that people typed is kept as written, so it can still contain a name. It would need cleaning before it is sent to an AI.

### How AI fits in later (not built)

1. **Suggest.** When no rule fits, AI gets the question and the similar past decisions, and suggests an answer with the decisions it is based on. The leader confirms or corrects it. This is one more function next to `analyse` in `server/providers/llm`, with the same mock and no-key behaviour.
2. **Decide.** AI answers alone only for a type and category where the leader has nearly always agreed with it, under a cost limit, and never for tenant disputes.

We show AI past decisions rather than fine-tune a model. A firm has too few unusual decisions to train on, a new decision helps straight away, and the AI can name the decision it followed. If a firm ever has thousands, the same records can be used for fine-tuning.

## Sample data

- Rules: spending up to €200, approve automatically. Spending over €200 up to €500, main person decides. LIS-014, spending over €200 up to €1,000, owner must agree. Tenant disputes about noise, main person decides.
- The existing notes stay. The LIS-014 note about the owner and the LIS-014 rule agree with each other.
- About 20 past decisions on finished requests, over the last 60 days, with the team lead answering a larger share in the first 30: all four types, answered by rules, main persons and the team lead, with realistic reasons. Some are similar to the waiting ones.
- Three waiting: a €600 heating repair for the team lead, not at LIS-014, with a similar past decision; a vendor conflict for the team lead that is already late; and one for Ana.
- At least two open heating requests, not at LIS-014, without a decision. The walkthrough needs both.
- Marta Silva's request at LIS-014 has no decision yet, so the reviewer can ask for one.

## Technical notes

- No new packages and no new outside services.
- Database, version 5 (an old demo database is rebuilt, as before): a `decisions` table, a `rules` table, new `activity` and `alerts` types. Money is stored in whole cents.
- The database itself allows only one waiting decision per request.
- Choosing a rule is a function without a database, in `server/domain`, next to the ranking rules.
- Who may ask, answer, withdraw and change rules is checked on the server, not only hidden on screen.
- Existing behaviour does not change. The existing tests pass, updated only for sample data.

### Left to the builder

Endpoint names, file layout, exact wording, and how the page looks on a narrow screen.

## Done when

With no key and no accounts, a reviewer can:

1. As Ana, ask for €120 on a request and see it approved at once by a rule.
2. Ask for €600 on a heating request and see that it waits for Carmen.
3. As Carmen, open Decisions, see the facts and a similar past decision, approve it with a reason and save it as a rule for all properties.
4. As Ana, ask for €580 on another heating request and see it approved at once by the new rule.
5. On Marta Silva's request at LIS-014, ask for €250 and record the owner's answer.
6. Skip ahead 1 day and see an alert for a decision nobody answered.
7. Read on Decisions how many were answered by rules, main persons and the team lead.

Automated tests cover choosing a rule (limits, owner first, most specific, replaced rules, totals, after a decline), who can answer including handover and missing people, refused actions, one waiting decision per request, what is blocked while one waits, saving a rule with an answer, similar decisions, and alerts. The README walkthrough is updated and shortened so that all three problems fit in 10 minutes.
