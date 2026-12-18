import { useState } from 'react';
import { useData } from './api.js';
import { euros } from '../../server/domain/decisions.js';
import { ANSWER_LABEL, ago, answeredBy, anyOf, date, duration, when } from './format.js';
import { DECISION_SHOW, decisionLink, decisionRow, narrowDecisions } from './filters.js';
import { readQuery } from './search.js';
import { FoundIn, Marked, SearchBox } from './SearchBox.jsx';
import { AddRule, AnswerDecision } from './decisionDialogs.jsx';
import { RequestsSkeleton } from './skeletons.jsx';
import { Bubbles, Empty, Icon, Level, NotLoaded, Tile, askFirst } from './ui.jsx';

const isFor = (d, me) => d.sentTo.some((s) => s.id === me.id);
const isLead = (me) => me.role === 'lead';
const Answer = ({ status }) => <span className={`tag answer-${status}`}>{ANSWER_LABEL[status]}</span>;

export function Decisions({ filters, me, now, act, ai }) {
  const { data, error } = useData('/decisions');
  const { data: ruleData } = useData('/rules');
  // Kept here, not in the card: the card goes away when a colleague answers first, and typed text must not.
  const [dialog, setDialog] = useState(null);
  if (!data || !ruleData) return error ? <NotLoaded error={error} /> : <RequestsSkeleton what="decisions" />;

  const { show, q } = filters;
  const waiting = narrowDecisions(data.waiting, q), decided = narrowDecisions(data.decided, q);
  const lists = { me: waiting.filter((d) => isFor(d, me)), waiting, decided, auto: decided.filter((d) => d.answeredAs === 'rule') };
  const count = (key) => (key === 'rules' ? ruleData.rules.length : lists[key].length);
  return (
    <>
      <div><h1>Decisions</h1><p className="lead">Questions that someone else has to answer. Rules settle the common ones, so only the rest wait here.</p></div>
      <Numbers {...data.numbers} periods={data.periods} />
      <div className="filters" role="group" aria-label="Filter decisions">
        <Bubbles current={show} options={Object.entries(DECISION_SHOW).map(([key, label]) => ({ key, label, count: count(key), href: decisionLink({ show: key, q }) }))} />
        <div className="filter-end">
          {show !== 'rules' ? <SearchBox label="Search decisions" placeholder="Question, property or #12" hint="Question, reason, property, vendor, tenant, who asked or answered, or request number" value={q} count={lists[show].length} onChange={(v) => location.replace(decisionLink({ show, q: v }))} />
            : isLead(me) && <button type="button" className="button primary" onClick={() => setDialog('rule')}><Icon name="plus" size={15} />Add rule</button>}
        </div>
      </div>

      {show === 'rules' ? <Rules {...ruleData} me={me} act={act} ai={ai} />
        : show === 'decided' || show === 'auto' ? <Decided rows={lists[show]} auto={show === 'auto'} me={me} act={act} query={readQuery(q)} searching={Boolean(q.trim())} />
        : lists[show].length ? lists[show].map((d) => <DecisionCard key={d.id} d={d} me={me} now={now} act={act} query={readQuery(q)} onAnswer={(x, answer) => setDialog({ d: x, answer })} />)
        : <section className="card flush">{q.trim() ? <Empty title="No matches">No waiting decision matches this search.</Empty>
          : show === 'me' && waiting.length ? <Empty title="Nothing waits for you">{waiting.length === 1 ? 'One decision waits' : `${waiting.length} decisions wait`} for someone else. <a className="link" href={decisionLink({ show: 'waiting' })}>See all waiting</a></Empty>
          : <Empty title="Nothing is waiting">Ask for a decision from the request you are working on.</Empty>}</section>}

      {dialog === 'rule' && <AddRule onClose={() => setDialog(null)} act={act} />}
      {dialog?.d && <AnswerDecision {...dialog} me={me} onClose={() => setDialog(null)} act={act} />}
    </>
  );
}

/** Is the leader still the bottleneck? Their share now, against the same kind of time before: a season against the last one like it. */
function Numbers({ now, before, periods }) {
  const share = (n) => Math.round((n.lead / n.total) * 100);
  if (!now.total) return <section className="card strip"><p>No decisions yet. {periods.now}.</p></section>;
  const change = before.total ? share(now) - share(before) : 0;
  return (
    <section className="card strip" aria-label={periods.now}>
      <p><strong className="n share">{share(now)}%</strong> answered by the team lead{change !== 0 && <span className="muted">, {change < 0 ? 'down' : 'up'} from {share(before)}% in {periods.before}</span>}</p>
      <p className="muted small n">{periods.now}: {now.total} {now.total === 1 ? 'decision' : 'decisions'}. {now.rule} by rules and AI, {now.owner} by owners, {now.lead} by the team lead.</p>
    </section>
  );
}

/** Everything needed to answer, so nobody has to go and look for it. */
function DecisionCard({ d, me, now, act, query, onAnswer }) {
  const mark = (text) => <Marked text={text} query={query} />;
  const { request: r } = d;
  return (
    <article className="card" aria-label={d.question}>
      <div className="with-tile decision-request">
        <Tile property={r.property} />
        <div>
          <a className="el strong" href={`#/request/${r.id}`}>#{r.id} {r.summary}</a>
          <span className="el muted small">{r.property ? <a href={`#/property/${r.property.id}`}>{mark(r.property.ref)}, {r.property.address}</a> : 'No property matched'}{r.vendor && <>. <a href={`#/vendor/${r.vendor.id}`}>{r.vendor.name}</a></>}</span>
          <FoundIn row={decisionRow(d)} query={query} />
        </div>
        <Level level={r.level} />
      </div>
      <Question d={d} me={me} now={now} act={act} mark={mark} onAnswer={onAnswer} />
    </article>
  );
}

/** The question, the facts and the buttons. On the Decisions page and on the request itself. */
function Question({ d, me, now, act, mark = (text) => text, onAnswer }) {
  const mine = isFor(d, me), covering = d.sentTo.find((s) => s.id === me.id)?.for;
  const withdraw = async () => { if (await askFirst({ title: 'Withdraw this decision?', quote: d.question, text: 'Nobody will be asked to answer it any more.', button: 'Withdraw' })) act('POST', `/decisions/${d.id}/withdraw`, {}, 'Decision withdrawn'); };
  return (
    <>
      <h2 className="question">{d.costCents && <span className="n">{euros(d.costCents)} </span>}{mark(d.question)}</h2>
      <p className="muted small">
        <span className="tag">{mark(d.typeLabel)}</span> Asked by {d.askedBy.name}, {ago(d.askedAt, now)}. {d.rule ? `Rule: ${d.rule.text}.` : d.ai && !d.ai.sure ? `AI was only ${d.ai.confidence}% sure that this rule fits: ${d.ai.rule}.` : d.ai?.sure && !d.ai.followed && d.costCents ? `The rule ${d.ai.rule} fits, but ${euros(d.costCents)} is more than the spending rules allow.` : d.declinedBefore ? 'Spending on this request was declined before, so no rule applies.' : 'No rule clearly fits.'}{' '}
        <span className={d.overdue ? 'late' : ''}>{d.overdue ? `Late by ${duration(new Date(now) - new Date(d.dueAt))}.` : `Answer by ${when(d.dueAt, now)}.`}</span>
      </p>
      {(d.approvedCents > 0 || d.invoicing.length > 0) && (
        <dl className="facts wide">
          {d.approvedCents > 0 && <div><dt>Approved</dt><dd>{euros(d.approvedCents)} so far on this request{d.type === 'spending' && `. The new total would be ${euros(d.costCents)}`}.</dd></div>}
          {d.invoicing.map((n) => <div key={n.id}><dt>Invoicing</dt><dd>{n.vendor && <b>{n.vendor.name}. </b>}{n.body}</dd></div>)}
        </dl>
      )}
      {d.similar.length > 0 && <>
        <h3 className="sub">Similar decisions</h3>
        <ul className="notes">{d.similar.map((s) => (
          <li key={s.id}>
            <span><span className="note-body">{s.costCents && <b className="n">{euros(s.costCents)} </b>}{s.question} <a className="link inline" href={`#/request/${s.requestId}`}>#{s.requestId}</a></span>
              <span className="block">“{s.reason}”</span><span className="muted small block">{answeredBy(s)}, {date(s.answeredAt)}. {s.why}.</span></span>
            <Answer status={s.status} />
          </li>
        ))}</ul>
      </>}
      <div className="decision-foot">
        {(!mine || covering) && <span className="muted small">{covering ? `You answer this for ${covering}, who is away.` : `Sent to ${anyOf(d.sentTo)}`}</span>}
        <span className="actions push">
          {(d.askedBy.id === me.id || isLead(me) || me.covers.some((s) => s.id === d.askedBy.id)) && <button type="button" className="button" onClick={withdraw}>Withdraw</button>}
          {(mine || isLead(me)) && <>
            <button type="button" className="button" onClick={() => onAnswer(d, 'declined')}>{d.ownerMustAgree ? 'Owner said no' : 'Decline'}</button>
            <button type="button" className="button primary" onClick={() => onAnswer(d, 'approved')}>{d.ownerMustAgree ? 'Owner agreed' : 'Approve'}</button>
          </>}
        </span>
      </div>
    </>
  );
}

/** On the request page: the waiting one with its buttons, then the earlier ones. */
export function RequestDecisions({ decisions, open, me, now, act, onAnswer }) {
  const waiting = decisions.find((d) => d.status === 'waiting'), rest = decisions.filter((d) => d !== waiting);
  const asked = (d) => d.askedBy.id === me.id || me.covers.some((s) => s.id === d.askedBy.id);
  const canTakeBack = (d) => open && d === decisions[0] && ['approved', 'declined', 'told'].includes(d.status) && (isLead(me) || (asked(d) && d.answeredAs === 'rule'));
  return (
    <>
      {waiting && <section className="card" aria-label="Waiting for a decision"><Question d={waiting} me={me} now={now} act={act} onAnswer={onAnswer} /></section>}
      {rest.length > 0 && (
        <section className="card">
          <h2>Decisions</h2>
          <ul className="notes">{rest.map((d) => (
            <li key={d.id}>
              <span><span className="note-body">{d.costCents && <b className="n">{euros(d.costCents)} </b>}{d.question}</span>
                {d.reason && <span className="block">“{d.reason}”</span>}
                {d.status === 'told' && <span className="block rule-says">The rule says: {d.rule.body}.</span>}
                <span className="muted small block">{d.typeLabel}, asked by {d.askedBy.name}. {d.status === 'told' ? 'Answered by a rule' : d.answeredAs === 'rule' ? `Rule: ${d.rule.text}` : answeredBy(d)}, {when(d.answeredAt, now)}{d.ai?.followed && `. AI was ${d.ai.confidence}% sure that this rule fits`}</span>
                {canTakeBack(d) && <TakeBack d={d} lead={isLead(me)} onClick={() => takeBack(d, isLead(me), act)} />}</span>
              <Answer status={d.status} />
            </li>
          ))}</ul>
        </section>
      )}
    </>
  );
}

const takeBack = async (d, lead, act) => {
  if (await askFirst({ title: lead ? 'Take back this answer?' : 'Ask the team lead instead?', quote: d.question, text: 'The decision waits again until a person answers it. The log keeps the first answer.', button: lead ? 'Take back' : 'Ask the team lead' })) act('POST', `/decisions/${d.id}/reopen`, {}, 'The decision waits for an answer again');
};

/** Undo a rule's answer, or any answer for a lead. The tooltip says what happens; the help line repeats it for touch screens. */
function TakeBack({ d, lead, onClick }) {
  const [label, help] = lead ? ['Take back answer', 'Cancels this answer. The question waits until someone answers it again. The log keeps the first answer.']
    : d.ai?.followed ? ['Rule doesn\'t fit? Ask the team lead', 'AI chose this rule. If it doesn\'t match the question, the team lead answers instead. The log keeps the rule\'s answer.']
    : ['Ask the team lead anyway', 'A rule answered this by itself. If this case needs the team lead, send it on. The log keeps the rule\'s answer.'];
  return <button type="button" className="button small-button" title={help} aria-description={help} onClick={onClick}>{label}</button>;
}

function Decided({ rows, auto, me, act, query, searching }) {
  const mark = (text) => <Marked text={text} query={query} />;
  const setExample = (d, use) => act('POST', `/decisions/${d.id}/example`, { use }, use ? 'Used as an example again' : 'No longer used as an example');
  if (!rows.length) return <section className="card flush"><Empty title={searching ? 'No matches' : 'Nothing decided yet'}>{searching ? 'No past decision matches this search.' : auto ? 'Answers that rules and AI give appear here, so you can check them.' : 'Answers appear here, with who gave them and why.'}</Empty></section>;
  return (
    <section className="card flush">
      <div className="table-wrap">
        <table className="requests decided">
          <thead><tr><th scope="col">Date</th><th scope="col">Decision</th><th scope="col">Cost</th><th scope="col">Property</th><th scope="col">Answer</th><th scope="col">By</th>{isLead(me) && (auto ? <th scope="col"><span className="sr">Take back</span></th> : <th scope="col" title="Untick it when the policy has changed. The decision stays on record.">Use as example</th>)}</tr></thead>
          <tbody>{rows.map((d) => (
            <tr key={d.id}>
              <td className="n">{date(d.answeredAt)}</td>
              <td><a className="el strong" href={`#/request/${d.request.id}`} title={d.question}>{mark(d.question)}</a><span className="el muted" title={d.reason ?? undefined}>{mark(d.typeLabel)}{d.reason && <>. “{mark(d.reason)}”</>}</span>{auto && <span className="el muted small" title={d.rule?.text}>{d.ai?.followed ? `AI was ${d.ai.confidence}% sure. ` : ''}{d.rule?.text}</span>}<FoundIn row={decisionRow(d)} query={query} /></td>
              <td className="n">{d.costCents ? euros(d.costCents) : <span className="muted">None</span>}</td>
              <td>{d.request.property ? <a className="strong" href={`#/property/${d.request.property.id}`}>{mark(d.request.property.ref)}</a> : <span className="muted">Not matched</span>}</td>
              <td><Answer status={d.status} /></td>
              <td><span className="el" title={d.answeredAs === 'rule' ? d.rule.text : answeredBy(d)}>{d.byOwner ? 'Owner' : d.ai?.followed ? 'AI, by a rule' : mark(answeredBy(d))}</span>{d.byOwner && <span className="el muted">via {mark(d.answeredBy.name)}</span>}</td>
              {isLead(me) && auto && <td>{d.request.status !== 'closed' && <TakeBack d={d} lead onClick={() => takeBack(d, true, act)} />}</td>}
              {isLead(me) && !auto && <td>{['owner', 'lead'].includes(d.answeredAs) && <input type="checkbox" aria-label={`Use as example: ${d.question}`} checked={d.isExample} onChange={(e) => setExample(d, e.target.checked)} />}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function Rules({ rules, removed, me, act, ai }) {
  const remove = async (r) => { if (await askFirst({ title: 'Remove this rule?', quote: r.text, text: 'It stays on record. Decisions already asked are not affected.', button: 'Remove' })) act('DELETE', `/rules/${r.id}`, undefined, 'Rule removed'); };
  return (
    <>
      <section className="card flush">
        <div className="card-head log-head"><h2>Rules</h2><span className="muted small">The owner goes first, then rules in your own words, then rules by type and amount. If none clearly fits, the team lead decides.</span></div>
        {ai === 'none' && rules.some((r) => r.body) && <p className="elsewhere">AI is off, so rules in your own words are not used now.</p>}
        {rules.length ? <ul className="rows">{rules.map((r) => (
          <li key={r.id}>
            <span className="row-main"><span className="strong">{r.text}</span><span className="muted small">Added by {r.addedBy.name}, {date(r.addedAt)}. {r.body && 'Read by AI. '}Used {r.handled === 1 ? 'once' : `${r.handled} times`}.</span></span>
            {isLead(me) && <button type="button" className="quiet" aria-label={`Remove rule: ${r.text}`} title="Remove rule" onClick={() => remove(r)}><Icon name="close" size={14} /></button>}
          </li>
        ))}</ul> : <Empty title="No rules yet">Every decision goes to the team lead.</Empty>}
      </section>
      {removed.length > 0 && (
        <details className="card">
          <summary><h2>Removed rules <span className="n muted">{removed.length}</span></h2></summary>
          <ul className="notes">{removed.map((r) => <li key={r.id}><span>{r.text}<span className="muted small block">Added by {r.addedBy.name}, {date(r.addedAt)}. Removed by {r.removedBy.name}, {date(r.removedAt)}</span></span></li>)}</ul>
        </details>
      )}
    </>
  );
}
