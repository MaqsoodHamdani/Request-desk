# Decisions Phase 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff ask for a decision on a request; rules answer or direct the common ones, and the team lead gets only the rest, with the facts and similar past decisions.

**Architecture:** Choosing a rule, who may answer and the wording of a rule are pure functions in `server/domain/decisions.js`, used by the server and by the rule form in the browser. `server/services/decisions.js` holds asking, answering and rules, and reads facts through the existing property service. A waiting decision is one more time limit in `domain/targets.js`, so alerts and the Late flag follow without extra code.

**Tech Stack:** Node 24, node:sqlite, node:http, React 19, Vite 8. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-16-decisions-phase-3-design.md`

## Global Constraints

- Runs with no key, no accounts and no `.env` file. No AI in this phase.
- Screens say "Vendor" and "Team lead". Search sits at the right end of the filter row.
- Money is whole cents in the database and the API. 1 to 100,000,000 cents.
- Question, reason: 3 to 1000 characters.
- Answer within: emergency 1 h, urgent 4 h, normal and low 24 h, from when it was asked.
- "Now" comes from `clock.now()`, so Skip ahead works.
- Existing tests change only for sample data.
- **No commits.** The user commits only when they ask. Each task ends with `npm test` passing.

## Review Focus

- Two people answer the same decision: the second gets a clear message and nothing changes. (Task 2)
- Everyone who could answer leaves the property while a decision waits: it goes to the team lead. (Task 2)
- A rule is removed while a decision it directed is waiting: the same people can still answer. (Task 2)
- Reset demo data after rules and decisions were added: no foreign key error. (Task 3)
- The approve dialog is open when someone else answers or the request refreshes: typed text stays, and the error is shown. (Task 5)

## Files

| File | Holds |
|---|---|
| `server/domain/decisions.js` (new) | Types, rule choice, overlaps, who answers, rule wording, euros |
| `server/domain/{targets,weights}.js` | The `decision` time limit |
| `server/db/{schema.sql,connection.js,repos.js,seed.js}` | Version 4, queries, sample data |
| `server/services/decisions.js` (new) | Ask, answer, withdraw, examples, similar ones, numbers, rules |
| `server/services/{requests,alerts}.js`, `server/app.js` | What is blocked while one waits, alert text, routes |
| `web/src/Decisions.jsx` (new) | Decisions page, the card, the Decisions section of a request |
| `web/src/decisionDialogs.jsx` (new) | Ask, Approve or Decline, rule form |
| `web/src/{App,RequestPage,Requests,Lists,filters,format,ui,skeletons}`, `styles.css`, `vite.config.js` | Changes to existing screens |
| `tests/decisions.test.js` (new), `tests/filters.test.js` | Tests |

---

### Task 1: Rules, without a database

**Files:** Create `server/domain/decisions.js`. Modify `server/domain/targets.js`, `weights.js`. Test: `tests/decisions.test.js`.

**Produces:**
- `TYPES = { spending, exception, vendor_conflict, tenant_dispute }`, each `{ label, many }`. `ACTIONS = { approve, main, owner, lead }`, each the words used in a rule.
- A rule: `{ id, type, propertyId, category, overCents, upToCents, action }`, null meaning any.
- `pickRule(rules, { type, propertyId, category, costCents, declinedBefore }) -> rule | null`
- `replacedBy(rules, draft) -> rule[]`, `goingFirst(rules, draft) -> rule[]`
- `answerers(action, { mainStaffId, backupStaffId }, askedById) -> number[]`, empty meaning the team lead
- `ruleProblem(rule) -> string | null`, `ruleText(rule, { propertyRef, categoryLabel }) -> string`, `euros(cents) -> string`
- `DECISION_HOURS` in `weights.js`. `limits(r)` adds `{ type: 'decision', dueAt }` when `r.decisionAskedAt` is set.

- [x] **Step 1: Write the failing tests**

```js
const rule = (o) => ({ id: 1, type: 'spending', propertyId: null, category: null, overCents: null, upToCents: null, action: 'approve', ...o });
const SMALL = rule({ upToCents: 20000 });
const pick = (rules, o) => pickRule(rules, { type: 'spending', propertyId: 14, category: 'heating', costCents: 20000, declinedBefore: false, ...o });
test('up to includes the amount, over does not', () => {
  const big = rule({ id: 2, overCents: 20000, upToCents: 50000, action: 'main' });
  assert.deepEqual([pick([SMALL, big])?.id, pick([SMALL, big], { costCents: 20001 })?.id, pick([SMALL, big], { costCents: 50001 })], [1, 2, null]);
});
test('the most specific rule wins, property before category', ...);       // 4 rules, removed one by one
test('an owner rule goes first, even before a more specific one', ...);
test('after a decline nothing is approved or sent to the main person, but the owner is still asked', ...);
test('a new rule replaces overlapping ones with the same scope, never an owner rule', ...);
test('rules that still go first are named', ...);                          // narrower, or owner
test('who answers: never the person who asked, except for the owner', () => {
  const p = { mainStaffId: 1, backupStaffId: 2 };
  assert.deepEqual([answerers('main', p, 1), answerers('main', p, 3), answerers('owner', p, 1), answerers('lead', p, 1)], [[2], [1, 2], [1, 2], []]);
});
test('a rule reads as a sentence', () => {
  assert.equal(ruleText(SMALL, {}), 'Spending up to €200 at any property: approve automatically');
});
test('a waiting decision has its own limit', ...);                         // 1, 4, 24, 24 hours
```

- [x] **Step 2:** Run `node --test tests/decisions.test.js`. Expected: FAIL, module not found.
- [x] **Step 3:** Implement. Specificity is property 2 + category 1. Ties go to the newest rule.
- [x] **Step 4:** Run `npm test`. Expected: PASS.

---

### Task 2: Asking, answering and rules on the server

**Files:** Modify `schema.sql`, `connection.js` (version 5), `repos.js`, `requests.js`, `alerts.js`, `app.js`. Create `server/services/decisions.js`. Test: `tests/decisions.test.js`.

**Produces:**
- Tables `rules` and `decisions` as in the spec. `decisions.status`: `waiting`, `approved`, `declined`, `withdrawn`. `answered_as`: `rule`, `main`, `lead`. `facts` is JSON. A unique index allows one waiting decision per request. `CHECK`s repeat what `ruleProblem` refuses.
- `activity` types `decision_asked`, `decision_answered`, `decision_withdrawn`; `alerts` type `decision`.
- Routes: `GET /api/decisions` -> `{ waiting, decided, numbers: { now, before } }`; `POST /api/requests/:id/decisions { type, question, costCents }`; `POST /api/decisions/:id/answer { answer, reason, rule? }`; `POST /api/decisions/:id/withdraw`; `POST /api/decisions/:id/example { use }`; `GET /api/rules` -> `{ rules, removed }`; `POST /api/rules`; `DELETE /api/rules/:id`.
- A decision in an answer: `{ id, type, typeLabel, question, costCents, status, askedBy, askedAt, answeredBy, answeredAs, answeredAt, reason, isExample, rule, declinedBefore, sentTo, request }`. Waiting ones add `dueAt, overdue, ownerMustAgree, approvedCents, invoicing, similar`.
- `GET /api/requests/:id` adds `decisions` and `approvedCents`. List items add `waitingDecision`. `GET /api/status` adds `decisionsForMe`.

- [x] **Step 1: Write the failing tests.** One each for: approved at once by a rule, with the rule in the log; no rule goes to the lead and a New request becomes In progress and theirs; only the right people may answer (403 for others, for the asker too); owner rule lets the asker record the answer; totals (asking €150 after €150 is refused, asking €300 goes past the €200 rule); merged reports add their approved total; after a decline €120 goes to the lead; second waiting decision refused; done, merge, property and category blocked while one waits; withdraw by asker or lead only; second answer refused with the first person's name; handover moves who can answer; nobody left means the lead; a removed rule still directs; answer plus rule saved together, and neither when the rule is wrong; only a lead adds or removes rules; a rule replaces an overlapping one; similar ones ranked, without rule-approved, withdrawn and excluded ones; numbers count a lead who is the main person as main; late decision raises one alert, one email, makes the request Late, and clears when answered; facts hold no tenant name, phone or email.
- [x] **Step 2:** Run them. Expected: FAIL.
- [x] **Step 3:** Schema, repositories, service, routes.
- [x] **Step 4:** Run `npm test`. Expected: PASS.

---

### Task 3: Sample data

**Files:** Modify `server/db/seed.js`. Tests: `tests/decisions.test.js`, and counts in existing tests.

- [x] **Step 1: Failing test:** 4 live rules; 3 waiting (one for Ana, two for Carmen, one late); at least 18 decided covering all four types; the lead's share in the last 30 days is below that of the 30 before; the €600 one has a similar past decision; at least two open heating requests besides LIS-014 have no decision; reset works after a rule and a decision were added.
- [x] **Step 2:** Run it. Expected: FAIL.
- [x] **Step 3:** Seed the rules, about 20 finished requests with a decision, one more open heating request (last in the list, so other IDs stay), and the waiting ones. No finished request from the last 30 days shares property and category with an open one or a sample message, so ranking does not change.
- [x] **Step 4:** Run `npm test`. Expected: PASS.

---

### Task 4: Decisions page and navigation

**Files:** Create `web/src/Decisions.jsx`. Modify `App.jsx`, `filters.js`, `format.js`, `ui.jsx`, `Lists.jsx`, `Requests.jsx`, `skeletons.jsx`, `styles.css`, `vite.config.js`. Test: `tests/filters.test.js`.

**Produces:** `readDecisionFilters(query) -> { show, q }` with `show` in `me`, `waiting`, `decided`, `rules`; `decisionLink({ show, q })`; `decisionRow(d)`; `narrowDecisions(items, q)`; `<DecisionCard d me now onAnswer act />`.

- [x] **Step 1: Failing tests** for reading, writing and searching these filters, and `activityText` for the three new types.
- [x] **Step 2:** Implement filters and wording. Run `npm test`. Expected: PASS.
- [x] **Step 3:** Build the page with its four bubbles, the numbers line, the Decided table with the example switch, and the Rules list with Add, Remove and removed rules.

---

### Task 5: Request page and dialogs

**Files:** Create `web/src/decisionDialogs.jsx`. Modify `RequestPage.jsx`.

**Produces:** `AskDecision({ r, onClose, act })`, `AnswerDecision({ d, answer, me, onClose, act })`, `AddRule({ onClose, act })`.

- [x] **Step 1:** Ask dialog, Decisions section with answer and withdraw buttons, the label that a request waits.
- [x] **Step 2:** Answer dialog with the optional rule. The sentence, the rules it replaces and those that go first come from `server/domain/decisions.js`.
- [x] **Step 3:** `npm test` and `npm run build`-equivalent (`npx vite build`). Expected: both pass.

---

### Task 6: Check and document

- [x] **Step 1:** Walk through the seven steps of "Done when" in a real browser, at desktop and phone size.
- [x] **Step 2:** Rewrite the README walkthrough so all three problems fit in 10 minutes, and describe decisions, rules and the new limits.
- [x] **Step 3:** Review the whole change with a fresh reviewer, fix what is real, and run `npm test` once more.
