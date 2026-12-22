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

**Approach.** One queue, fed by a webhook, replaces personal inboxes. The choices that matter:
- **Ranking is layered, and the safety layer doesn't depend on AI.** Danger words in English, Portuguese and Spanish force Emergency. AI sets priority and category. Keyword rules take over when AI is off or fails. Every request shows why it ranked where it did.
- **Uncertainty escalates; it never defers.** An unsure request takes the higher priority and is flagged for a person. Guessing high costs a few minutes; guessing low costs a tenant.
- **Nothing starts without an owner.** An employee takes a request, or the team lead assigns it with everyone's load in view. The clock runs until the request is started, not merely taken, and late requests raise alerts.
- **Seasons change what may wait, never what is urgent.** The firm runs on Standard; the team lead plans Peak periods ahead, and **Repeat next year** copies one a year on. Peak only lets Low jobs wait and gives vendors and the team lead longer before an alert. Normal, Urgent, Emergency and the danger words are the same in both.
- **Mode switches are predictable.** A request keeps the mode it arrived in, including for later priority changes. Periods run midnight to midnight in the property's timezone. The Operating modes page previews each coming switch: the settings and rules it changes, the seasonal staff whose last day is near, and the property uses about to end.

**From ranked to done: the field team.** A request isn't done until someone has been to the property. A small team does that work on fixed hours, travel eats into them, and some visits can't move. Today those trade-offs are made by phone and nobody records why. The additional context names three informal rules firms already use; we made each one explicit, with its reason on screen:

| Firms already | In the app |
|---|---|
| Defer reactive work until a cluster justifies the trip | A small Low job waits until the work in its area is worth the drive |
| Compete for the same staff in narrow time windows on peak days | One person can't be given fixed visits that don't all fit in their windows |
| Let a property's commercial importance influence priority | A key property goes first, but only among visits due the same day with the same priority |

- **The problem and the work are separate records.** A request is the problem; a visit is one day's physical work, and a request can have several. Scheduled work, such as changeovers and inspections, is a visit with no request. Every assignment change is logged.
- **Capacity includes travel.** Each day counts the drive from home, between visits and back against the person's hours, from a zone-to-zone table (15 minutes within a zone, 45 between; placeholders).
- **A placing order anyone can predict:**
  1. Emergencies: danger to life first, then the oldest.
  2. Fixed visits, by their window.
  3. Everything else by due day, then priority, then key property. The team lead marks key properties, and each change is logged.
- **System-led, coordinator-managed, manager-visible.** **Assign someone** estimates the job's length and lists everyone who could go: their free time, the driving it adds and what would have to move. One is **Recommended**: fewest moves, then fewest pushed to a later day, then least extra driving, then most room left. The coordinator confirms in one click, and a list that went stale is refused. A move only displaces lower-ranked work, never a fixed visit or work under way, and never past a deadline; the log records why and who confirmed. The team lead sees every day on **Field team** but is not in the loop, and can't take a request from a coordinator who may already have sent someone.
- **Replanning has cut-offs.** Whoever planned a visit can move it, with a reason, until 24 hours before a fixed window opens (the tenant was told) or 18:00 the evening before otherwise, and never once someone is on site. The new person must have the skill, be working, have room and fit the window.
- **Estimates learn.** A new visit takes the median of the last 10 finished visits of the same kind, once there are 3; until then 1h, or 1h 30m for an emergency. Finished visits show the estimate beside the actual time.
- **Field staff get a narrow view.** Their own dashboard and **My week**: visits in driving order, the problem, the tenant's phone and how to get in. No money, no one else's work. They mark **On site**, **Done** with a note, or **Can't make it** with a reason, which puts the visit back and alerts the request's owner until someone is sent. Office and field read the same data, so each sees the other's changes within a second.
- **Small jobs share a trip.** A Normal or Low job goes to the first day next week when someone is in its area with room. A Low job with nobody due there is held until the area's waiting work is worth the round trip, and never later than two days before it is due. Normal and above are never held, and a coordinator can always send someone at once.
- **Never silent.** Nothing moves fixed visits or work under way by itself. When no plan fits, the page says who is full and with what. An Emergency nobody was given alerts at once, and again if nobody is on site after 2 hours. Visits follow their request: its deadline, merges, links and closing.

### Problem 2: knowledge in individuals (built second)

**Why.** It is triage's other half. Ranking a request and handling it both need context that usually sits in one person's head. Closing a request is the cheapest moment to write that context down.

**Approach.** Capture knowledge as a side effect of the work, and show it where the next person needs it.
- **A page per property.** Quirks, tenants, vendors, invoicing exceptions, a main person and a backup, and a log built from what people did rather than what they remembered to write down.
- **Write at closing, read at the request.** Closing asks one optional question for the next person; the request page shows what was fixed there before. On site, the visit card shows access, shut-offs, heating and notes, and the done note goes back into the log.
- **Absence and leaving are different cases.** A colleague covers someone away until their first day back; **Hand over** moves the work of someone who leaves. Properties flags where the firm depends on one person's memory.
- **Seasonal staff end cleanly.** Work handed to them is a loan, returned the day after their last day to whoever lent it, or to the team lead if that person has left too, with the reason logged. Running the return twice changes nothing, and manual changes are left alone. A field person's last day is refused while they still have visits after it, so nothing is dropped silently.
- **The team lead owns the roster.** The **Team** page lists office and field staff with their first and last days. **Add a person** adds a coordinator or a field person (skill, area, hours a day); a last day makes them seasonal.
- **Property use is dated.** A holiday let or a monthly let, with dates, so a home repurposed for the slow months shows as such on the property and its requests.

### Problem 1: decisions at the leader (added third)

**Why.** We first planned it as a design only. Once the request page held the cost, vendor, invoicing exceptions and history, asking for a decision there was a small step. That fits the brief's "integrated" better than a separate approvals tool would.

**Approach.** Take the routine questions off the team lead, and make the rest quick to answer.
- **Two kinds of rule, and code checks the money.** Rules by type and amount are matched by the app. For rules in plain words, AI only picks which one applies; amounts are always checked by code. When AI is under 70% sure, the question goes to the team lead, unless AI says the rule is about another subject.
- **Only the owner asks.** They know the job; a colleague covering for them can ask too. A request nobody has shows only **Assign** (team lead) or **Assign to me**.
- **Questions arrive ready to decide.** The facts, plus up to three similar past decisions. Any answer can become a rule.
- **Limits flex with the season; oversight doesn't.** A rule applies in every mode or at Peak only. In the sample data staff approve up to €200 alone, €400 at Peak. Coordinators scale with the season and the team lead doesn't, so we trade a little spending control for speed when a guest is waiting. Rules that ask the owner still apply at Peak.
- **The bottleneck is measured like with like.** The app shows the team lead's share of answers against the previous 30 days. During a Peak it compares with the last Peak, or the 30 days before this one, never with a slow month.
- **A vendor when the field team is full.** The cost goes through the same rules, and the vendor is final only once it is approved; if declined, the visit waits for the field team again. The alternative is to move another visit within its limits. Both are on the record.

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

Only the cuts a reader would reasonably expect us to make or question. Each was a decision, not an oversight.

- **Automatic duplicate merging.** The app flags a likely duplicate and a person merges it. A wrong merge hides a tenant's second problem, which costs far more than a minute of someone's time.
- **Tenant and vendor portals.** Tenants already reach the firm on WhatsApp and email. A portal is a product of its own, and another channel to watch.
- **Invoices and payments.** That is the accounting system's job. We keep only invoicing exceptions, as knowledge.
- **AI-written knowledge.** Notes come from the person who did the work. A generated note can sound right and be wrong, and wrong knowledge is worse than none.
- **A word-matching fallback for plain-word rules.** In testing it approved "paint the walls black instead of white" under a white-paint rule. When AI is unavailable the question goes to the team lead: slower, but safe.
- **Suggesting answers from past decisions.** Every decision already stores its facts, answer and reason. Suggestions are worth building once there is enough history to trust.
- **Full route optimisation.** The scheduler plans one person, one skill and one day at a time, with zone-to-zone travel, and checks that flexible work fits the day rather than timing it around fixed windows. Live traffic, visits that need two people and planning a whole week at once are the next layer, when the firm's days are tight enough to need them.
- **A native field app.** The field page is a web page that works on a phone. A native app earns its cost only if working offline proves essential. Lengths are learned from taps, so a late tap makes a job look longer; acceptable at this scale.
- **Pricing, inventory and channels by season.** These belong to the firm's booking and revenue tools. This app takes only what it needs from them, the mode and each property's use, so a pricing decision that turns homes into monthly lets shows up here as a change of use.
- **Deadlines by property use.** A holiday let with guests in it may need a tighter deadline at Peak, not a looser one: a guest staying three days can't wait three working days. The targets need the firm's input before we encode them.

### What we would change next

These are things we held back on purpose to keep the prototype simple. Each works in a basic form today; the next step is known. In order of impact:

1. **Calibrate the AI on the firm's own policy.** Priorities, danger words and decision rules are our assumptions, not the firm's. Collect the real rules with the team lead, rewrite rules and prompts with examples from the firm's past requests, and score the result on a labelled set of their messages before switching it on. Fine-tuning only if prompting stops improving and there is enough labelled data.
2. **Take the team lead out of the critical path.** Today only the team lead approves, and nobody else can mark them away. Name a second approver for small emergency amounts, let another person set the lead's cover, and allow an absence to be booked ahead. Work handed to someone who is away, or a request linked by hand to their property, should go straight to their cover.
3. **Reroute a visit the moment it fails.** When a field person taps **Can't make it**, the visit goes back and the request's owner is alerted to choose again. Next, the scheduler offers the next best person at once, under the same rules, and a visit nobody marked done is flagged the next morning instead of staying on its own day. We kept one path for every move until that path was trusted.
4. **Harden the decision rules.** Check limits across linked requests, so one job split in two can't pass under a limit twice. Warn when a plain-word rule is vague or contradicts another, and let the app, not AI, work out date limits such as "within six months".
5. **Place without a click when nothing has to move.** We built automatic placing, then went back to one confirming click so a person owns each choice. Once coordinators agree with the recommendation most of the time, a visit that moves nothing else can be placed directly and logged.
6. **Return visits.** A job waiting for parts needs a second visit: the time left, the day the parts arrive, and the same person if possible. We left it out because each of those is its own edge case; real visit data will show how often it happens.
7. **A field page for daily use.** Push notifications when the office changes someone's day, and photos on the done note. The one-second refresh is enough for a demo, not for a van.
8. **A tenant page.** Moving in, moving out and moving between homes, with a check when a phone number already belongs to another tenant. Today the first match wins, and a former tenant is matched to their old home.
9. **Regional calendars.** Public holidays count as working days, so Normal and Low targets run out early. This needs a calendar per country and region.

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
