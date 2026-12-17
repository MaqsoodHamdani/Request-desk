# Request desk: scope document

Design notes for each phase are in `docs/superpowers/specs/`.

## 1. What we built, and why

The brief values coherence over coverage. So we picked problems that meet at one moment: **a request being handled**. One page answers three questions about it:
- how urgent is it (problem 4);
- what do we already know here (problem 2);
- who may approve the spending (problem 1).

The features feed each other. Closing a request writes knowledge, and that knowledge shapes the next request and the next decision.

### Problem 4: triage under load (built first)

This is the problem tenants feel. Requests reach Iberian property managers through WhatsApp, phone and email, into personal inboxes. Whoever sees a message first handles it.

- **One way in.** A webhook takes WhatsApp's real message format. A repeated message ID never creates a second request.
- **Ranking, in order:**
  1. Danger words, in English, Portuguese and Spanish, always mean Emergency.
  2. AI sets priority, category and how sure it is.
  3. Keyword rules take over when AI is off, fails, or takes longer than 5 seconds.

  Every request shows why it is ranked where it is.
- **Unsure never means later.** When AI is under 70% sure, no keyword matched, or AI ranks two or more levels below the keywords, the request takes the higher priority and is marked **Needs a check**.
- **Time limits per priority.** Breaking one raises an alert in the app and by email.
- **Duplicates** are flagged for staff to merge, never merged by the app.

### Problem 2: knowledge in individuals (built second)

This is triage's other half. Ranking a request and handling it both need context that usually sits in one person's head. Closing a request is the cheapest moment to write it down.

- **A property page** with quirks, tenants, vendors, invoicing exceptions, a main person and a backup. Its log is built from what people did, never written by hand.
- **Shown where it's used.** The request page shows **Fixed here before** and **Good to know**. Closing a request asks one optional question for the next person.
- **Absence.** **Away and back**: one colleague covers, nothing is moved, and everything returns on the first day back. **Hand over** is for someone who leaves.
- **Risk view.** Properties with **No backup**, **Known by one person** or **Nothing recorded**.

### Problem 1: decisions at the leader (added third)

This was planned as a design only. Once the request page held cost, vendor, invoicing exceptions and history, asking for a decision there was a small step, and it fits the brief better than a separate approvals tool would.

- **Two kinds of rule.**
  - By type and amount: the app matches these itself.
  - In plain words: AI picks which one applies.

  The owner's rules always go first.
- **AI picks a rule and says how sure it is. It never decides from its own judgement**, and the app checks amounts, not AI. Under 70% sure, or when a condition isn't met, the question goes to the team lead.
- **What reaches the team lead.** Each question comes with the facts and up to three similar past decisions. Any answer can become a rule.
- **The bottleneck is measured.** The Decisions page shows the team lead's share against the 30 days before.

## 2. Not built: activity without progress (problem 3)

We left it out because it doesn't meet the request page. It is about work that isn't requests. It needs a second kind of work, and a weekly rhythm we couldn't show in ten minutes. What follows is a proposed design. It is not built or tested.

**Goal.** Forward-looking work gets an owner and protected time. Each week, the leader can see what moved the firm forward, without timesheets.

**Starting point.** Reactive work is already fully recorded: every request, status change and decision, with who and when. The missing half is the forward-looking work.

**Design.**

- **Initiatives**, a deliberately small second kind of work: a goal in one sentence, an owner, a due date, a next step, and a weekly time budget.
- **Suggested from data, not brainstorms.** A weekly **Worth fixing for good** list, at most five items:

  | Signal | Suggested initiative |
  |---|---|
  | 3 or more requests at one property in one category within 90 days | Replace the part instead of repairing it again |
  | The team lead keeps answering the same question | Write the rule |
  | **No backup** or **Known by one person** | Add a backup, and write down what is known |
  | A vendor often holds requests on hold | Find a second vendor |

- **Protected time reuses Away and back.** A focus block is a short absence with a cover. Emergencies still reach the cover at once. No new routing is needed.
- **Progress without timesheets.** Each week, one line per initiative on what moved, plus the new next step. An initiative with no new step for 14 days is marked **Stalled**.
- **The leader's weekly view:**
  - reactive load, read from the log;
  - how many focus blocks were interrupted;
  - which initiatives moved and which stalled;
  - the new suggestions.

  If focus blocks keep getting interrupted, that is the finding: the team is too small for its portfolio.

**Risks.**
- A three-person team loses a third of its capacity to one focus block. Blocks may need to be shorter, or taken one person at a time.
- Suggestions that are ignored turn into noise.
- The weekly view must show the team's load, not rank people.
- The thresholds (3 in 90 days, 14 days) are guesses to tune.

**Build order.**
1. Initiatives and the weekly check-in.
2. Focus blocks, on top of absences.
3. Suggestions: plain queries, no AI.
4. The weekly view.

No new outside services are needed.

## 3. Trade-offs

### Principles

- **One problem end to end before the next.** Each had a short agreed spec, and the 10-minute walkthrough had to pass after every phase.
- **Runs without our credentials.**
  - Every AI step has a fallback that needs no AI.
  - A mock AI (`LLM_PROVIDER=mock`) runs the AI steps without a key.
  - Replies to tenants are always simulated.
- **Mocks behind real interfaces.** Channels, AI and mail each have one interface, with the mock and the real version side by side. All property data goes through `server/db/repos.js`.
- **Err towards safety.**
  - Danger words override AI.
  - When the app is unsure, it ranks higher, never later.
  - Unclear negations ("Not sure but I think it smells of gas") still count as danger.
- **Few dependencies.** Node's own HTTP server, SQLite and `fetch`; no Express and no AI SDK. Besides those: React, Vite and nodemailer.

### Decisions we reversed

| First position | Final | Why |
|---|---|---|
| AI only fills the category when rules find none | AI sets priority and category; rules are the fallback | On 24 hard messages, AI got 18 right and the rules 9. AI caught 6 of 6 emergencies, the rules 2. On 120 ordinary messages they were level (AI 103 to 106, rules 105). |
| AI also returns a summary and a reason | Priority, category and confidence only | No change in accuracy over 144 messages, and fewer tokens |
| Unsure requests wait for a person | Ranked at once at the higher priority, and flagged | Holding a message back is the failure problem 4 describes |
| No AI in decisions | AI picks among the team lead's plain-word rules | Rules by type and amount can't say "white paint only" |
| The main person answers some decisions | Only the team lead; staff record the owner's answer | Sending a question from a main person to their own backup was confusing, and the brief names the leader |
| No absence feature | Away and back | The brief names absence and leave, not only resignation |
| No sign-in; anyone acts as anyone | Sign-in, one shared password, each person sees their own share | Showing each employee only their share needs to know who they are |

**How we measured.**
- **Keyword rules**, first run on 120 unseen messages: 64 right before the rewrite, 105 after.
- **AI picking decision rules:**
  - 29 of 30 new questions right.
  - Questions written to trick it: 1 of 8 worked before the prompt was tightened, 0 of 16 after.
  - Rerun of 142 questions: 137 right, 4 sent to the team lead without need, 1 wrong. The wrong one was a date misjudged, and it was right in 15 of 15 repeats.

The test messages were written for testing, not taken from real tenants, so accuracy on real messages may be lower.

### Who sees what

- Employees see their own requests, unassigned ones, and a colleague's while covering for them.
- We decided against showing colleagues' requests in lists, even read only: a list should hold only work you can act on.
- The exception is the property page. It shows a colleague's work there that is in progress, on hold or done, read only. What is happening at a home is exactly the knowledge problem 2 must share.
- A colleague's New request shows nowhere.

### Cut

- **Real WhatsApp and email, and sending to tenants.** These need accounts and approval, and add no product behaviour. The interfaces are ready for them.
- **Tenant and vendor portals.** Tenants prefer to send a message, and each portal is a product of its own.
- **Invoices and payments.** Only invoicing exceptions are kept, as knowledge.
- **AI in knowledge**, such as generated notes or a chat assistant.
- **Learning from past decisions.** Each decision keeps the facts as they were asked, the answer and the reason, so this can come later. The first step would be AI suggesting an answer from similar past decisions, with the team lead confirming. We would show the model past examples rather than fine-tune it: a firm has too few unusual decisions to train on.
- **Per-person passwords, password reset, single sign-on.**
- **Public holidays** (working days skip weekends only), and **planning an absence ahead**.

### Limits of the demo

- **Priorities are our own guesses.** We found no Iberian standard, so the danger words, keywords and time limits are ours. Tuning them means editing `server/domain`, not a screen.
- **With AI off, all three features still work.**
  - Triage gets worse only on unusual wording.
  - Knowledge never used AI.
  - In decisions, rules in plain words stop applying, and those questions go to the team lead.

  We tried matching shared words instead of AI. It approved "paint the walls black instead of white" under a white-paint rule, so we didn't ship it.
- **The decision rules are samples.** The team lead changes them under **Decisions → Rules**.
- **Anyone signed in can use the demo tools** (skip time, reset the data). `DEMO_MODE=0` turns them off.
- **The webhook doesn't check signatures yet**, so the server listens only on `127.0.0.1`.
- **A sign-in lasts 12 hours.**

### Next, in order

From `docs/edge-cases.md`:

1. If the only team lead is suddenly ill, nobody else can mark them away, so decisions stall. Let a second person set a cover.
2. Work can be handed to someone who is away, with no warning. Warn, or send it to their cover.
3. A request linked by hand to an away person's property stays unassigned. Send it to the cover.
4. Public holidays count as working days, so Normal and Low limits run out early. This needs a calendar per country and region.
5. Tenants can't move out or move to another home. This needs a tenant page.
6. Emergency spending waits as long as nobody answers. Name a second approver for small amounts.
7. One job split over two requests can stay under a spending limit twice.
8. Plain-word rules that are vague or contradict each other aren't flagged when written.

## 4. Deploying for a firm

- **Data.**
  - Import properties, tenants, owners and vendors from the firm's property system, and keep them in sync through `server/db/repos.js`.
  - Fill the knowledge early: it is only as good as what gets written in the first weeks.
- **Channels.**
  - WhatsApp Business through Meta's Cloud API: a business number, signature checks through the existing `verify` hook, and approved templates for replies after the 24-hour window.
  - Inbound email through the mail provider's webhook.
  - Outbound email from the firm's domain, with SPF and DKIM.
- **Identity and security.**
  - Per-person accounts through Google or Microsoft sign-in, and more than one person with team-lead rights.
  - HTTPS, with the session cookie marked `Secure`.
  - Demo tools off.
- **Out-of-hours emergencies.** Today alerts reach the app and one email address. A gas leak at 2 a.m. needs a call or push message to whoever is on duty.
- **The firm's own settings:**
  - response targets, working hours and regional holidays;
  - categories, and danger words reviewed by native Portuguese and Spanish speakers;
  - spending limits and owner rules;
  - the screens in Portuguese and Spanish.
- **Privacy (GDPR).**
  - Tenant messages are personal data, and vulnerability flags are sensitive.
  - The firm needs a data processing agreement with the AI provider, hosting in the EU, a retention period, and backups.
  - Names and contact details are already removed from decision questions before AI reads them. Triage still sends the tenant's own text.
- **Check AI first.** Run AI and the keyword rules side by side on a few hundred of the firm's real messages before relying on AI. The firm pays for its own key.
- **Hosting.** One server with SQLite and nightly backups is enough for one firm. Several servers, or many firms, need Postgres.
- **Pilot.** Run it two weeks beside WhatsApp with one team, and measure:
  - time to first response for emergencies;
  - how often staff change the priority;
  - the share of requests closed with a useful note;
  - the team lead's share of decisions, which the app already shows.
