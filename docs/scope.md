# Request desk: scope document

## 1. The problems we built for, and why

The brief values coherence over coverage. So we picked problems that meet at one moment: **a request being handled**. One page answers four questions about it:
- how urgent is it (problem 4);
- what do we already know here (problem 2);
- who may approve the spending (problem 1);
- who goes there, and when (the field team, part of problem 4).

The three feed each other. Closing a request writes knowledge, and that knowledge shapes the next request and the next decision.

The additional context adds no new problem; it changes each of these three. Activity swings between near-full and half or less, and staffing, services and channels move with it. A system tuned for one steady state is wrong half the year, but not where it first looks: staff scale with the work, so a tenant's deadline should not change with the season. What doesn't scale is the team lead, who still answers the decisions at peak, and what does change is who works there and what each property is used for. And a request is only done once someone has been to the property, by a small team with fixed hours, so triage carries on into the field team's day.

### Problem 4: triage under load (built first)

**Why.** It is the problem tenants feel. Requests reach Iberian property managers through WhatsApp, phone and email, into personal inboxes, and whoever sees a message first handles it.

**Approach.**
- **One queue** fed by a webhook.
- **Ranking, in order:**
  1. Danger words, in English, Portuguese and Spanish, always mean Emergency.
  2. AI sets priority and category.
  3. Keyword rules take over when AI is off or fails.
- **The reason is shown.** Every request shows why it is ranked where it is.
- **Unsure never means later.** When the app is unsure, the request takes the higher priority and is flagged for a person to check.
- **Nothing starts without an owner.** An employee takes a request, or the team lead gives it to one, seeing how much work each person has. Only then can it start. Taking a request doesn't stop its clock; starting it does.
- **Late requests raise alerts.**
- **Seasons change what may wait, not what is urgent.** The firm runs on Standard, and the team lead plans Peak periods ahead. Peak lets Low jobs wait until the rush is over, and gives vendors and the team lead longer before an alert: a firm's choice, not an assumption. Normal, Urgent, Emergency and the danger words are the same in both. The cycle comes back every year, so a planned period has **Repeat next year**, which plans the same dates a year on.
- **A request keeps the mode it arrived in.** A switch never moves work already open, and a later priority change uses the mode the request arrived in. Each request shows that mode.
- **Days in the property's own timezone.** A period runs from 00:00 on its first day to 24:00 on its last, in Lisbon or Madrid time. This is the same clock the working-day targets already use.
- **No silent switches.** The Operating modes page lists each coming switch and what it changes for new requests: the settings, and the rules that start or stop. Beside it are the last days of seasonal staff, with where their work goes, and the property uses that are about to end.

**From ranked to done: the field team.** A few people do the physical work: cleaning between guests, inspections and repairs. Their hours are fixed, travel eats into them, and some work can't move, such as a changeover before guests arrive. An emergency on a full day means something else gives way. Today that choice is made by phone, and nobody records why. The additional context names three informal rules firms already use. Each one is now explicit, and gives its reason on screen:

| Firms already | In the app |
|---|---|
| Defer reactive work until a cluster justifies the trip | A small Low job waits until the work in its area is worth the drive |
| Compete for the same staff in narrow time windows on peak days | One person can't be given fixed visits that don't all fit in their windows |
| Let a property's commercial importance influence priority | A key property goes first, but only among visits due the same day with the same priority |

- **Requests, visits and assignments are separate.** A request is the problem. A visit is physical work on one day, and a request can have several. The visit's assignee says who does it, and every change is in the log. Scheduled work, such as changeovers and inspections, is a visit with no request.
- **Each day counts work and travel.** It includes the drive from home to the first visit, between visits, and back home, against the person's hours. Travel comes from a zone-to-zone table: 15 minutes within a zone and 45 between zones, as placeholders.
- **A placing order the team can predict:**
  1. Emergencies, with danger to life (such as gas) before the rest, then the oldest.
  2. Fixed visits, by their window.
  3. Everything else by the day it is due, then priority, then key property. The team lead marks key properties, and each change is logged.
- **System-led, coordinator-managed, manager-visible.** When a coordinator clicks **Assign someone**, the scheduler first gives the time the job should take, then lists everyone who could go: their visits that day, their free time, the driving it adds, and what would have to move for each, with the reason. The best is marked **Recommended**: fewest moves, then fewest moved to a later day, then least extra driving, then most room left. The coordinator confirms it or picks another, and the visit is made and placed in one step. Only a request someone has can get a visit. Only visits it outranks can move, never fixed ones or work under way. A moved visit goes to a colleague with room that day, or else to the first later day with room, never past its deadline. The log says the scheduler rescheduled it, with the reason, and who confirmed. A list that went stale in the meantime is refused. Everyone in the office sees each day on **Field team**, which only shows who is busy with what; the team lead isn't asked. A request a coordinator has is locked to them, so the team lead can't move it away while they may have sent the field team: only they give it back.
- **Change the plan, within limits.** Whoever plans a visit (the request's owner, the team lead, or for scheduled work the property's main person or backup) can give it to someone else or another day, with a reason. That is allowed until 24 hours before a fixed visit's window opens, because the tenant or guest was told, or until 18:00 the evening before for other visits. It is never allowed once someone is on site. The new person must do that work, be working, have room and fit any window, and a fixed visit keeps its window.
- **Lengths are learned.** A new visit takes the middle value of how long the last 10 finished visits of the same kind took, from on site to done, once there are 3. Until then it is 1h, or 1h 30m for an emergency. The coordinator can change it, and finished visits show the estimate beside the actual time.
- **Field staff have their own page.** Each person signs in to a dashboard: today's visits, work and driving, what is next, today's route and the week ahead. **My week** lists each day's visits in driving order, with the problem, the tenant's phone and how to get in. Nothing else is visible to them: no money, no other people's work. They mark **On site** and **Done** with a note, or send a visit back as **Can't make it**, before going or once there, with a reason; it then waits for someone again, and the request's owner gets an alert until someone is sent. On site is only theirs to mark. The request's owner can mark a visit done, and the field page shows it. The office and the field page read the same data, so each sees the other's changes within a second, and the field page lists what the office changed for them in the last day.
- **Small jobs share a trip.** When nobody works in a Normal or Low job's area today, it goes to the first day in the next week that someone is there with room. If nobody is due there, a Low job is held until the work waiting in that area takes at least as long as the drive there and back. The hold always ends two days before the job is due, and sooner if the request is new and must be started, or if that last day fills up. The coordinator can still send someone at once. Normal, Urgent and Emergency jobs are never held.
- **Never silent.** The app never moves fixed visits or work already under way by itself. When no plan works, the page says who is full and with what. An Emergency nobody was given raises an alert at once, and one with nobody on site after 2 hours raises another. A visit nobody was given stays on the list the next day.
- **Visits follow their request.** Its deadline moves with the request's priority, unless the team lead sets a date. Sending someone starts the request. If a request is merged or linked to another property, its open visits go with it. Once it is finished, they come off the plan.

### Problem 2: knowledge in individuals (built second)

**Why.** It is triage's other half. Ranking a request and handling it both need context that usually sits in one person's head. Closing a request is the cheapest moment to write that context down.

**Approach.**
- **A page per property** holds its quirks, tenants, vendors, invoicing exceptions, a main person, a backup, and a log built from what people did.
- **Shown where it's used.** The request page shows what was fixed there before. Closing a request asks one optional question for the next person.
- **Absence and leaving.** A colleague covers someone who is away until their first day back. **Hand over** is for someone who leaves.
- **Risk view.** Properties shows where the firm depends on one person's memory.
- **Read on site.** A field person's visit card shows how to get in, the shut-offs, the heating and the property's notes, and their done note goes into the request's log.
- **Seasonal staff with an end date.** Properties and requests handed to them are recorded as loans and go back to whoever handed them over the day after their last day. Running the return twice changes nothing, places changed by hand are left alone, and if the original person has also left, the work goes to the team lead, with the reason in the log. After their last day they can't sign in or be handed work. Seasonal field staff use the same first and last day: outside those days they aren't planned, and a last day is refused while they have visits planned after it, so the office changes the plan first and nothing is dropped silently.
- **The team lead keeps the team.** The **Team** page lists everyone, office and field, with their first and last day. **Add a person** adds a coordinator or a field person (skill, area, hours a day); a last day makes them seasonal. They sign in at once, and field staff are planned from their first day.
- **A property's current use,** such as a holiday let or a monthly let, with dates. This is how a home repurposed for the slow months is recorded. It shows on the property and on its requests.

### Problem 1: decisions at the leader (added third)

**Why.** We first planned it as a design only. Once the request page held the cost, vendor, invoicing exceptions and history, asking for a decision there was a small step. That fits the brief's "integrated" better than a separate approvals tool would.

**Approach.**
- **Rules answer the common questions.** Rules come in two kinds:
  - by type and amount, which the app matches itself;
  - in plain words, where AI only picks which rule applies.
- **The app, not AI, checks amounts.** When AI is under 70% sure that a plain-word rule fits, the question goes to the team lead. The one exception is a rule about another subject, which is ignored.
- **Only whoever has the request asks.** They know the job. A request nobody has shows only **Assign** (team lead) or **Assign to me**; its status, vendor, category, decisions and field team appear once someone has it. A colleague covering for them can ask too.
- **What reaches the team lead.** Each question comes with the facts and up to three similar past decisions. Any answer can become a rule.
- **Spending rules by mode.** A rule can apply in every mode or at Peak only. In the sample data, staff can approve up to €200 alone, and up to €400 at Peak. Coordinators scale with the season, but the team lead does not, so a higher limit trades a little spending control for speed when a guest is waiting. A rule that asks the owner still applies at Peak.
- **The bottleneck is measured, like with like.** The app shows the team lead's share of answers against the previous 30 days. During a Peak it is measured since the Peak started, against the last Peak, or else the 30 days before it began: a peak is never judged against a slow month when an earlier peak is on record.
- **A vendor when the field team is full.** When nobody has room, a request's visit can go to an outside vendor, and the cost goes through these same rules. The vendor is final only once the cost is approved; if it is declined, the visit waits for the field team again. The other way out is to change the plan for another visit, within its limits. Both are on the record.

## 2. The problem we did not build: activity without progress (problem 3)

**Why not.** Time. We chose depth on three connected problems over a thin pass on four, and problem 3 sits furthest from the request page they share. It builds on what already exists: the activity log, absences and decisions supply most of its inputs. What it adds is a second kind of work beside requests and a weekly rhythm, and its thresholds need a few weeks of a firm's real data to tune. The design below is ready to build, but not built or tested.

**Goal.** Forward-looking work gets an owner and protected time. Each week, the leader can see what moved the firm forward, without timesheets.

**Starting point.** Reactive work is already fully recorded: every request, status change and decision, with who and when. The missing half is the forward-looking work.

**Design.**

- **Initiatives**, a deliberately small second kind of work: a goal in one sentence, an owner, a due date, a next step, and a weekly time budget.
- **Suggested from data, not brainstorms.** A weekly **Worth fixing for good** list, at most five items:

  | Signal | Suggested initiative |
  |---|---|
  | 3 or more requests at one property in one category within 90 days | Replace the part instead of repairing it again |
  | The team lead keeps answering the same question | Write the rule |
  | A property with no backup, or known by one person | Add a backup, and write down what is known |
  | A vendor often holds requests on hold | Find a second vendor |

- **Slow months are when lasting fixes happen.** The "Worth fixing for good" list and focus blocks are planned into the quiet season, when reactive load drops.
- **Protected time reuses the absence feature.** A focus block is a short absence with a cover. Emergencies still reach the cover at once. No new routing is needed.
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

## 3. Trade-offs within the build

### What we prioritized

- **One problem end to end before the next.** The 10-minute walkthrough had to pass after every phase.
- **Runs without our credentials.**
  - Every AI step has a fallback: keyword rules for triage, and rules by type and amount for decisions.
  - With AI off, all three features work. Triage only gets worse on unusual wording, and plain-word decision rules go to the team lead.
  - A mock AI shows the AI steps without a key.
- **Mocks behind real interfaces.** Channels, AI and mail each have one interface, with the mock and the real version side by side. All property data goes through one data layer (`server/db/repos.js`).
- **Err towards safety.**
  - Danger words override AI.
  - When the app is unsure, it ranks higher, never later.
  - Unclear negations ("Not sure but I think it smells of gas") still count as danger.
- **Each person sees only work they can act on.** Employees see their own requests, unassigned ones, and a colleague's while covering. The exception is the property page, which shows colleagues' work there read only, because that is the knowledge problem 2 must share.
- **Recommended by rules, not AI.** The order is fixed and every reason shown is the real one, so a coordinator can predict it and disagree with it.
- **Importance breaks ties only.** Letting a key property overtake more urgent work would undo what problem 4 fixes.
- **Holding makes a tenant wait to save a drive.** So it applies to Low jobs only, and the page shows the last day.
- **Setup in under 5 minutes.** Node's own HTTP server, SQLite and `fetch` instead of Express and an AI SDK. Besides those: React, Vite and nodemailer.

### Decisions we reversed

| First position | Final | Why |
|---|---|---|
| AI only fills the category when rules find none | AI sets priority and category; rules are the fallback | On 24 hard messages, AI got 18 right and the rules 9, and caught 6 of 6 emergencies against 2. On 120 ordinary messages they were level. |
| AI also returns a summary and a reason | Priority, category and confidence only | Accuracy didn't change over 144 messages, and it uses fewer tokens |
| Unsure requests wait for a person | Ranked at once at the higher priority, and flagged | Holding a message back is the failure problem 4 describes |
| No AI in decisions | AI picks among the team lead's plain-word rules | Rules by type and amount can't express "white paint only". On 30 new questions AI picked right 29 times, and after hardening 0 of 16 attempts to trick it worked. |
| Any plain-word rule AI is unsure about sends the question to the team lead | Not when AI says the rule is about another subject and is under 40% sure | A rule about vendors coming back sent a €150 job that the €200 rule allows to the team lead in 11 of 25 runs, and in 1 of 25 after the change. Ignoring every rule under 40% would be unsafe: AI was often only 10–35% sure of a rule on the right subject whose condition was broken, so the app would have paid a vendor it shouldn't. |
| Normal jobs also wait longer at Peak | Only Low jobs wait longer | It hid the overload instead of handling it |
| A third mode, Quiet, for the slow months | Standard and Peak only | Quiet's deadlines matched Standard's, because staff scale down with the work, and Standard's spending limits already suit a month when the team lead has time. What a slow month does change is who works and how homes are used, and both have their own dates |
| The team lead confirms every field visit | The coordinator confirms from the scheduler's list, with one recommended | The team lead became the bottleneck for routine work. Placing visits with no click at all hid the choice; one click on a recommendation keeps a person accountable and costs seconds |

The test messages were written for testing, not taken from real tenants, so accuracy on real messages may be lower.

### What we cut

- **Merging duplicates automatically.** The app flags a likely duplicate, and a person merges it. A wrong merge would hide a tenant's second problem, which costs more than a minute of a person's time.
- **Tenant and vendor portals.** Tenants already message the firm by WhatsApp and email, and each portal is a product of its own.
- **Invoices and payments.** That is the accounting system's job. Only invoicing exceptions are kept, as knowledge.
- **AI in knowledge**, such as generated notes or a chat assistant. Knowledge is only useful if it is right. Notes come from the person who did the work; a generated note can sound right and be wrong.
- **Word matching as a fallback for plain-word rules.** In our test it approved "paint the walls black instead of white" under a white-paint rule. Sending the question to the team lead is slower, but safe.
- **Learning from past decisions.** Each decision already keeps its facts, answer and reason, so the data is building up. Suggesting answers from it is worth doing once there is enough history to trust.
- **A timeline for flexible work.** Fixed visits are checked against each other's windows, with the drive between them. Flexible work is only checked to fit in the day, not around those windows by the clock. That is the next step once the firm's days are that tight.
- **A field app.** The field page works on a phone, but there is no offline mode, no notifications and no location tracking. A visit that is never marked done stays on its own day. Lengths are learned from what people tap, so a late tap makes a job look longer.
- **The sample field team works in Lisbon only.** Elsewhere the request page says to send a vendor.
- **Return trips.** Once someone is on site, a visit can only be marked done. A second visit would need its own time, a day the parts arrive, and the same person preferred, so it is left out.
- **Planning beyond one person, one skill and one day.** Real routing and live traffic. Several people on one visit, which needs an assignment table. Matching on more than one skill. Vendors' own calendars. Planning a whole week at once: today each day is planned on its own, and later days are only checked for room.
- **Importance by client.** Today each property is marked key on its own. Marking an owner key would mark all their homes at once, with the same tie-break rule.
- **Pricing and inventory positioning** stay in the firm's booking and revenue tools: this app handles requests and the people who do the work. What it needs from them is the mode and each property's use, so a pricing change that turns homes into monthly lets shows here as a change of use.
- **Booking channels by mode** (Airbnb, Booking.com, direct). Each active channel is also a source of requests: a new mock behind the existing channel interface.
- **Whether a change of use paid off.** Occupancy, revenue and operating costs before and after, which needs the firm's booking and accounting data.
- **Deadlines by property use.** A holiday let with guests in it needs a tighter deadline at peak, not a looser one: a guest staying three days can't wait three working days.
- **Use-aware notes and targets.** Notes tagged with the use they were written under, and targets that depend on use, such as a faster turnaround between holiday guests.

### What we would change next

In order of impact:

1. **Calibrate the AI on the firm's own policy.** Today's priorities, danger words and decision rules are our assumptions, not the firm's. We would start with a working session with the team lead to collect the real rules: what counts as urgent, who approves what, and each owner's exceptions. Then we rewrite the rules and prompts, add examples from the firm's past requests and decisions, and score the result on a labelled set of their messages before switching it on. Fine-tuning comes in only if prompting stops improving and there is enough labelled data.
2. **Remove single points of failure in approvals.** A sick team lead stalls every decision, and emergency spending waits on one person. Let a second person set a cover, and name a second approver for small emergency amounts.
3. **Complete cover routing.** Work handed to someone who is away, or a request linked by hand to their property, should go to their cover, not sit with them or stay unassigned.
4. **Harden the rules.** Check spending limits across linked requests, so one job split in two can't pass under a limit twice. Flag plain-word rules that are vague or contradict each other when they are written.
5. **Regional calendars.** Public holidays count as working days, so Normal and Low targets run out early. This needs a calendar per country and region.
6. **Tenant lifecycle.** Moving in, moving out and moving between homes need a tenant page.

## 4. What deploying this for a firm would take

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
  - Demo tools (skip time, reset data) off.
- **Out-of-hours emergencies.** Today alerts reach the app and one email address. A gas leak at 2 a.m. needs a call or push message to whoever is on duty.
- **The firm's own settings.** We found no Iberian standard, so ours are placeholders, and today they live in code.
  - Response targets, working hours and regional holidays.
  - Categories, and danger words reviewed by native Portuguese and Spanish speakers.
  - Spending limits and owner rules.
  - Time limits by mode, Peak spending limits, zones and travel times.
  - The field team: each person's skill, area and hours, the firm's fixed-visit windows, and which properties are key.
  - The screens in Portuguese and Spanish.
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
