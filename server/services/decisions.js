// Decisions that someone other than the person handling a request has to make.
// Rules answer or direct the common ones. The rest go to the team lead, with similar past decisions.
// AI only finds which rule in plain words fits a question. What happens then is the rule's, and amounts are checked here.
import { tx } from '../db/connection.js';
import { CATEGORIES } from '../domain/categories.js';
import { ACTIONS, TYPES, answerers, euros, forAi, replacedBy, ruleProblem, ruleText, settle } from '../domain/decisions.js';
import { isPast, limits, modeAt } from '../domain/targets.js';
import { withoutPersonalData } from '../domain/text.js';
import { CONFIDENCE_LIMIT, LEVELS } from '../domain/weights.js';
import { askAi } from './ai.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';

const person = (id, name) => (id ? { id, name } : null);
const isLead = (staff) => staff.role === 'lead';
/** The owner answered, and `answeredBy` only wrote it down. */
const byOwner = (d) => d.ruleAction === 'owner' && ['approved', 'declined'].includes(d.status);
/** "Spending, €600" */
const title = (d) => `${TYPES[d.type].label}${d.costCents ? `, ${euros(d.costCents)}` : ''}`;

/** What two decisions have in common, as "Same property, same category". */
function inCommon(a, b) {
  const same = [['propertyId', 'property'], ['category', 'category'], ['contractorId', 'vendor']]
    .filter(([key]) => a[key] && a[key] === b[key]).map(([, word]) => `same ${word}`);
  return { count: same.length, text: same.join(', ').replace(/^s/, 'S') };
}

export function makeDecisions({ db, repos, clock, properties, away, modes, llm, llmTimeoutMs = 5000 }) {
  /** Rules in force now at this request's property: a rule for one operating mode counts only while it is in force there. */
  const liveFor = (r) => {
    const mode = modeAt(repos.modePeriods.list(), clock.now(), r.propertyCountry);
    return repos.rules.live().filter((x) => !x.mode || x.mode === mode);
  };
  const toRule = (r) => ({
    id: r.id, type: r.type, body: r.body, propertyId: r.propertyId, category: r.category, overCents: r.overCents, upToCents: r.upToCents, action: r.action, mode: r.mode,
    text: ruleText(r, { propertyRef: r.propertyRef, categoryLabel: CATEGORIES[r.category]?.label }),
    addedBy: person(r.createdBy, r.creatorName), addedAt: r.createdAt, handled: r.handled,
    ...(r.removedAt && { removedBy: person(r.removedBy, r.removerName), removedAt: r.removedAt }),
  });

  const ruleOf = (id) => toRule(repos.rules.get(id));

  function mustGet(id) {
    const d = repos.decisions.get(id);
    if (!d) throw notFound('That decision does not exist');
    return d;
  }
  function mustWait(d) {
    if (d.status === 'waiting') return;
    const what = { approved: 'already approved', declined: 'already declined', told: 'already answered', withdrawn: 'withdrawn' }[d.status];
    throw conflict(`This decision was ${what} by ${d.answererName ?? 'a rule'}`);
  }

  const leads = () => repos.staff.list().filter(isLead);
  /**
   * Who a waiting decision is for, from today's people: a handover moves it too, and whoever covers stands in for someone away.
   * Nobody answers their own question because they cover: it goes to the next person, or waits for the lead.
   * @returns {{lead: boolean, own: number[], to: {id: number, forId: number}[]}} own: the people themselves, away or not
   */
  function sentTo(d) {
    // Each person once, and as themselves rather than as a cover.
    const standIns = (ids) => ids.map((forId) => ({ id: away.standIn(forId), forId }))
      .sort((a, b) => (a.id !== a.forId) - (b.id !== b.forId)).filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i);
    const own = answerers(d.ruleAction ?? 'lead', d.propertyId ? d : null);
    const to = standIns(own).filter((x) => d.ruleAction === 'owner' || x.id !== d.askedBy);
    if (to.length) return { lead: false, own, to };
    const lead = leads().map((s) => s.id);
    return { lead: true, own: lead, to: standIns(lead).map((x) => (x.id === d.askedBy ? { id: x.forId, forId: x.forId } : x)) };
  }

  /**
   * Spending approved on this request, plus that of reports merged in after it was approved.
   * askAgain: some of it was approved for another property or category, so other rules may apply to the same total now.
   */
  function approved(request) {
    const own = repos.decisions.lastApproved(request.id);
    // ponytail: a report merged into a report that was then merged here may count twice. That only makes the check stricter.
    const merged = repos.requests.mergedInto(request.id).filter((m) => !own || m.mergedAt >= own.answeredAt).map((m) => repos.decisions.lastApproved(m.id));
    const counted = [own, ...merged].filter(Boolean);
    return {
      approvedCents: counted.reduce((sum, d) => sum + d.costCents, 0),
      askAgain: counted.some((d) => d.facts.property !== request.propertyRef || d.facts.category !== request.category),
    };
  }
  const declinedBefore = (request) => [request, ...repos.requests.mergedInto(request.id)].some((r) => repos.decisions.hasDeclined(r.id, 'spending'));

  function view(d) {
    return {
      id: d.id, type: d.type, typeLabel: TYPES[d.type].label, question: d.question, costCents: d.costCents, status: d.status,
      askedBy: person(d.askedBy, d.askerName), askedAt: d.askedAt,
      answeredBy: person(d.answeredBy, d.answererName), byOwner: byOwner(d), answeredAs: d.answeredAs, answeredAt: d.answeredAt, reason: d.reason,
      isExample: Boolean(d.isExample), declinedBefore: d.facts.declinedBefore,
      rule: d.ruleId ? { id: d.ruleId, action: d.ruleAction, text: ruleOf(d.ruleId).text, body: ruleOf(d.ruleId).body } : null,
      // The rule in plain words that AI chose, and whether it was sure enough to follow it.
      ai: d.aiRuleId ? { rule: ruleOf(d.aiRuleId).text, confidence: d.aiConfidence, sure: d.aiConfidence >= CONFIDENCE_LIMIT, followed: d.aiRuleId === d.ruleId } : null,
      sentTo: d.status !== 'waiting' ? [] : sentTo(d).to.map(({ id, forId }) => ({ ...person(id, repos.staff.get(id).name), ...(id !== forId && { for: repos.staff.get(forId).name }) })),
      request: {
        id: d.requestId, summary: d.summary, level: d.level, status: d.requestStatus, category: d.category, categoryLabel: CATEGORIES[d.category]?.label ?? d.category,
        property: d.propertyId ? { id: d.propertyId, ref: d.propertyRef, address: d.propertyAddress, city: d.propertyCity } : null,
        vendor: person(d.contractorId, d.contractorName), tenant: d.tenantName,
      },
    };
  }

  /** Everything needed to answer without opening anything else. */
  function waitingView(d, now) {
    const request = repos.requests.get(d.requestId);
    const { dueAt } = limits({ ...request, country: request.propertyCountry }).find((l) => l.type === 'decision');
    const similar = repos.decisions.precedents(d.type, d.id)
      .map((p) => ({ p, common: inCommon(d, p), gap: d.costCents && p.costCents ? Math.abs(d.costCents - p.costCents) : Infinity }))
      .filter(({ common }) => common.count)
      .sort((a, b) => b.common.count - a.common.count || (a.gap === b.gap ? 0 : a.gap - b.gap) || b.p.answeredAt.localeCompare(a.p.answeredAt))
      .slice(0, 3);
    return {
      ...view(d), dueAt, overdue: isPast(dueAt, now), ownerMustAgree: d.ruleAction === 'owner',
      approvedCents: approved(request).approvedCents,
      invoicing: properties.invoicingFor(request),
      similar: similar.map(({ p, common }) => ({
        id: p.id, requestId: p.requestId, question: p.question, costCents: p.costCents, status: p.status, reason: p.reason,
        answeredBy: person(p.answeredBy, p.answererName), byOwner: byOwner(p), answeredAt: p.answeredAt, why: common.text,
      })),
    };
  }
  const one = (d) => (d.status === 'waiting' ? waitingView(d, clock.now()) : view(d));

  /** The lead sees every decision; anyone else those they asked, answered, or that are sent to them. */
  function list(staff) {
    const now = clock.now();
    const theirs = (d) => isLead(staff) || d.askedBy === staff.id || d.answeredBy === staff.id || (d.status === 'waiting' && isFor(d, staff));
    const span = modes.compare();
    const numbers = (from, to) => {
      const n = { rule: 0, owner: 0, lead: 0, ...Object.fromEntries(repos.decisions.countBy(from, to).map((r) => [r.answeredAs, r.n])) };
      return { ...n, total: n.rule + n.owner + n.lead };
    };
    return {
      waiting: repos.decisions.waiting().filter(theirs).map((d) => waitingView(d, now)).sort((a, b) => b.overdue - a.overdue
        || LEVELS.indexOf(a.request.level) - LEVELS.indexOf(b.request.level) || a.askedAt.localeCompare(b.askedAt)),
      // ponytail: sends every decided one, like Requests does. Page them once there are thousands.
      decided: repos.decisions.decided().filter(theirs).map(view),
      numbers: { now: numbers(span.now.from, span.now.to), before: numbers(span.before.from, span.before.to) },
      periods: { now: span.now.label, before: span.before.label },
    };
  }

  const isFor = (d, staff) => sentTo(d).to.some((x) => x.id === staff.id);
  const countFor = (staff) => (staff ? repos.decisions.waiting().filter((d) => isFor(d, staff)).length : 0);

  /** For the request page. */
  const forRequest = (request) => ({
    decisions: repos.decisions.ofRequest(request.id).map(one),
    ...approved(request),
  });

  const log = (requestId, actorId, entry) => repos.activity.insert({ requestId, actorId, createdAt: clock.now().toISOString(), ...entry });

  /** The request as it is now, and what the rules look at. Throws when this can't be asked. */
  function mayAsk(requestId, { type, costCents }, actor) {
    const r = repos.requests.get(requestId);
    if (!r) throw notFound('That request does not exist');
    if (r.status === 'closed') throw conflict('This request is closed and can no longer be changed');
    // Only whoever has the request asks: they know the job. Whoever covers for them while they are away stands in.
    if (!r.assigneeId) throw badRequest('Assign this request to someone first', 'assigneeId');
    if (r.assigneeId !== actor.id && !away.covers(actor.id, r.assigneeId)) throw forbidden(`Only ${r.assigneeName}, who has this request, can ask for a decision on it`);
    if (r.decisionAskedAt) throw conflict('This request already waits for a decision. Answer or withdraw that one first');
    const { approvedCents, askAgain } = approved(r);
    if (type === 'spending') {
      if (!costCents) throw badRequest('Enter the total cost', 'costCents');
      if (costCents < approvedCents || (costCents === approvedCents && !askAgain)) {
        throw badRequest(`${euros(approvedCents)} is already approved for this request. ${askAgain ? 'Ask for at least that total' : 'Ask only if the total is higher'}`, 'costCents');
      }
    }
    const declined = declinedBefore(r);
    return {
      r, approvedCents, declined: type === 'spending' && declined,
      c: { type, propertyId: r.propertyId, category: r.category, costCents, declinedBefore: Boolean(costCents) && declined, saidNo: repos.decisions.hasDeclined(requestId, type) },
    };
  }

  /** Which rule in plain words fits, if any. Null without such rules, or when AI is off, slow or wrong: then only the exact rules count. */
  async function readRules({ r, c }, question) {
    const rules = forAi(liveFor(r), c);
    if (!rules.length) return null;
    const clean = (text) => withoutPersonalData(text, r.tenantName);
    const out = await askAi(() => llm.chooseRule({
      question: clean(question), cost: c.costCents ? euros(c.costCents) : null, about: `${CATEGORIES[r.category]?.label ?? r.category}: ${clean(r.summary)}`, today: clock.now().toISOString().slice(0, 10),
      rules: rules.map((x) => ({ body: x.body, then: ACTIONS[x.action] })),
    }), llmTimeoutMs * 2, (o) => (o.rule === null || Boolean(rules[o.rule])) && o.confidence >= 0 && o.confidence <= 100);
    if (out?.failure) console.warn(`AI could not read the rules: ${out.failure}`);
    return !out || out.failure || out.rule === null ? null : { ruleId: rules[out.rule].id, confidence: Math.round(out.confidence) };
  }

  /** @param {{type: string, question: string, costCents: number|null}} input costCents is the total for the request */
  async function ask(requestId, input, actor) {
    const { type, question, costCents } = input;
    const ai = await readRules(mayAsk(requestId, input, actor), question);
    // Look again: the request or the rules may have changed while AI was answering.
    const { r, c, approvedCents, declined } = mayAsk(requestId, input, actor);
    const live = liveFor(r);
    const chosen = ai && forAi(live, c).find((x) => x.id === ai.ruleId);
    const sure = chosen && ai.confidence >= CONFIDENCE_LIMIT;
    // Not sure whether a rule applies: the team lead decides, even if an exact rule would have said yes.
    const rule = chosen && !sure ? null : settle(live, c, chosen || null);
    const status = { approve: 'approved', tell: 'told' }[rule?.action] ?? 'waiting';
    const byRule = status !== 'waiting';
    const nowIso = clock.now().toISOString();
    // As things are now: these can't be worked out later, and an AI would learn from them.
    const facts = {
      property: r.propertyRef, city: r.propertyCity, country: r.propertyCountry, category: r.category, priority: r.level, request: r.summary,
      tenantPriority: r.tenantFlagged ? r.tenantFlagReason ?? 'Priority tenant' : null, vendor: r.contractorName,
      approvedCents, declinedBefore: declined, invoicing: properties.invoicingFor(r).map((n) => n.body),
    };

    const id = tx(db, () => {
      const newId = repos.decisions.insert({
        requestId, type, question, costCents, facts, ruleId: rule?.id ?? null, ...(chosen && { aiRuleId: chosen.id, aiConfidence: ai.confidence }), askedBy: actor.id, askedAt: nowIso,
        status, ...(byRule && { answeredAs: 'rule', answeredAt: nowIso }),
      });
      // Asking is starting work on it.
      if (r.status === 'new') {
        repos.requests.update(requestId, { status: 'in_progress', respondedAt: r.respondedAt ?? nowIso });
        log(requestId, actor.id, { type: 'status_changed', fromValue: 'new', toValue: 'in_progress' });
      }
      log(requestId, actor.id, { type: 'decision_asked', toValue: title({ type, costCents }), reason: question });
      if (byRule) log(requestId, null, { type: 'decision_answered', fromValue: title({ type, costCents }), toValue: status, reason: `Rule: ${ruleOf(rule.id).text}${rule === chosen ? `. AI was ${ai.confidence}% sure that it fits` : ''}` });
      // The team lead sees each answer AI gave, so a wrong one is caught early.
      // One open notice per request is enough: it leads to all of its answers.
      if (byRule && rule === chosen && !repos.alerts.open().some((x) => x.requestId === requestId && x.type === 'ai_answered')) repos.alerts.insert({ requestId, type: 'ai_answered', dueAt: nowIso, createdAt: nowIso });
      return newId;
    });
    return one(mustGet(id));
  }

  /** The vendor on a request, once their cost is approved. Working together once is enough to know the property. */
  function setVendor(requestId, contractorId, actor) {
    const r = repos.requests.get(requestId);
    if (r.contractorId === contractorId) return;
    repos.requests.update(requestId, { contractorId });
    log(requestId, actor.id, { type: 'contractor_set', fromValue: r.contractorName, toValue: contractorId && repos.contractors.get(contractorId).name });
    if (contractorId && r.propertyId) properties.attachVendor(r.propertyId, contractorId, actor);
  }

  /** @param {{answer: 'approved'|'declined', reason: string, rule?: object|null}} input rule: save this one for next time */
  function answer(id, { answer: status, reason, rule = null }, actor) {
    const d = mustGet(id);
    mustWait(d);
    const { own, to } = sentTo(d);
    const ids = [...new Set([...own, ...to.map((x) => x.id)])];
    if (!isLead(actor) && !ids.includes(actor.id)) {
      throw forbidden(`Only ${[...to.map((x) => repos.staff.get(x.id)).filter((s) => !isLead(s)).map((s) => s.name), 'a team lead'].join(', ').replace(/, ([^,]*)$/, ' or $1')} can answer this`);
    }
    if (rule && d.ruleAction === 'owner') throw badRequest('The owner is asked every time, so this can\'t become a rule', 'rule');
    if (rule && !rule.body && rule.type !== d.type) throw badRequest('The rule must be about the same type of decision', 'rule');
    tx(db, () => {
      repos.decisions.update(id, { status, reason, answeredBy: actor.id, answeredAs: d.ruleAction === 'owner' ? 'owner' : 'lead', answeredAt: clock.now().toISOString() });
      log(d.requestId, actor.id, { type: 'decision_answered', fromValue: title(d), toValue: d.ruleAction === 'owner' ? `owner_${status}` : status, reason });
      // It was about sending a vendor in the field team's place: the request has that vendor only if the cost is approved.
      const sent = repos.visits.ofDecision(id);
      if (sent && status === 'approved') setVendor(d.requestId, sent.contractorId, actor);
      else if (sent && sent.contractorId === d.contractorId) setVendor(d.requestId, null, actor);
      if (rule) saveRule(rule, actor);
    });
    return view(mustGet(id));
  }

  function withdraw(id, actor) {
    const d = mustGet(id);
    mustWait(d);
    if (d.askedBy !== actor.id && !isLead(actor) && !away.covers(actor.id, d.askedBy)) throw forbidden(`Only ${d.askerName} or a team lead can withdraw this`);
    tx(db, () => {
      repos.decisions.update(id, { status: 'withdrawn', answeredBy: actor.id, answeredAt: clock.now().toISOString() });
      log(d.requestId, actor.id, { type: 'decision_withdrawn', toValue: title(d) });
    });
    return view(mustGet(id));
  }

  /**
   * The rule did not fit, or the answer was a mistake: the team lead answers it instead. Whoever asked may do this
   * after a rule answered; a lead always. The property's owner still can't be skipped.
   */
  function reopen(id, actor) {
    const d = mustGet(id);
    const asker = d.askedBy === actor.id || away.covers(actor.id, d.askedBy);
    if (!isLead(actor) && !(asker && d.answeredAs === 'rule')) throw forbidden('Only a team lead can take back an answer');
    if (!['approved', 'declined', 'told'].includes(d.status)) throw conflict('There is no answer to take back');
    if (d.requestStatus === 'closed') throw conflict('This request is closed and can no longer be changed');
    if (repos.decisions.ofRequest(d.requestId)[0].id !== d.id) throw conflict('A newer decision was asked on this request. Take back that one first');
    tx(db, () => {
      repos.decisions.update(id, { status: 'waiting', ruleId: d.ruleAction === 'owner' ? d.ruleId : null, answeredBy: null, answeredAs: null, answeredAt: null, reason: null, askedAt: clock.now().toISOString() });
      log(d.requestId, actor.id, { type: 'decision_reopened', fromValue: d.status, toValue: title(d), reason: d.reason });
    });
    return one(mustGet(id));
  }

  /** Policy changes: an old decision can stop being shown as similar, without losing it. */
  function setExample(id, use, actor) {
    const d = mustGet(id);
    if (!isLead(actor)) throw forbidden('Only a team lead can change this');
    if (!['owner', 'lead'].includes(d.answeredAs)) throw badRequest('Only decisions that a person made are used as examples');
    repos.decisions.update(id, { isExample: use });
    return view(mustGet(id));
  }

  // ---------- Rules ----------
  /** Runs inside the caller's transaction. Rules with the same scope and some of the same amounts make way. */
  function saveRule(rule, actor) {
    if (!isLead(actor)) throw forbidden('Only a team lead can change rules');
    const problem = ruleProblem(rule);
    if (problem) throw badRequest(problem, 'rule');
    if (rule.propertyId && !repos.properties.get(rule.propertyId)) throw badRequest('That property does not exist', 'propertyId');
    const nowIso = clock.now().toISOString();
    for (const old of replacedBy(repos.rules.live(), rule)) repos.rules.update(old.id, { removedAt: nowIso, removedBy: actor.id });
    return repos.rules.insert({ ...rule, createdBy: actor.id, createdAt: nowIso });
  }
  const addRule = (rule, actor) => toRule(repos.rules.get(tx(db, () => saveRule(rule, actor))));

  function removeRule(id, actor) {
    if (!isLead(actor)) throw forbidden('Only a team lead can change rules');
    const r = repos.rules.get(id);
    if (!r || r.removedAt) throw notFound('That rule was already removed');
    repos.rules.update(id, { removedAt: clock.now().toISOString(), removedBy: actor.id });
  }
  const rules = () => ({ rules: repos.rules.live().map(toRule), removed: repos.rules.removed().map(toRule) });

  return { setVendor, list, countFor, forRequest, ask, answer, withdraw, reopen, setExample, rules, addRule, removeRule };
}
