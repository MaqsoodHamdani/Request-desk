import { useState } from 'react';
import { useData } from './api.js';
import { anyOf, date, CHANNEL_LABEL, DUE_VERB, LEVELS, LEVEL_LABEL, activityText, ago, countByLevel, dayDiff, dueText, duration, levelSentence, senderName, time, when, plural } from './format.js';
import { ALERTS, filterLink, isMine } from './filters.js';
import { whyText } from './Requests.jsx';
import { AssignTo } from './dialogs.jsx';
import { DashboardSkeleton, RowsSkeleton } from './skeletons.jsx';
import { Empty, Icon, Level, LevelBar, NeedsCheck, Status, Tile } from './ui.jsx';

const left = (r, now) => new Date(r.dueAt) - new Date(now);

/** The whole team's work at a glance: what to start with, what just came in, and what is stuck. */
export function Dashboard({ items, me, staff, now, act, onSimulate }) {
  const { data: activity } = useData('/activity');
  const { data: missed } = useData('/missed');
  if (!items) return <DashboardSkeleton />;
  const open = items.filter((r) => r.status !== 'closed');
  return (
    <>
      <Greeting items={open} me={me} now={now} />
      {me.away && (
        <div className="banner">
          <Icon name="calendar" size={18} />
          <p><strong>You are marked as away until {date(me.away.backAt)}.</strong> {me.away.cover.name} sees your requests and can answer your decisions.</p>
          <button type="button" className="button primary" onClick={() => act('DELETE', `/staff/${me.id}/away`, undefined, 'Welcome back')}>I am back</button>
        </div>
      )}
      {missed && <Missed {...missed} now={now} act={act} />}
      <Numbers items={open} now={now} />
      <div className="grid">
        <StartHere items={open} me={me} staff={staff} now={now} act={act} onSimulate={onSimulate} />
        <LateOnes items={open} now={now} />
        <NewRequests items={open} now={now} />
        <ComingUp items={open} now={now} />
        <section className="card flush span12" aria-labelledby="activity-title">
          <div className="card-head"><h2 id="activity-title">Recent activity</h2></div>
          {!activity ? <RowsSkeleton rows={5} /> : <Activity entries={activity} now={now} />}
        </section>
      </div>
    </>
  );
}

function Greeting({ items, me, now }) {
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const emergencies = items.filter((i) => i.level === 'emergency' && i.status === 'new');
  const mine = items.filter((i) => isMine(i, me.id));
  const late = mine.filter((i) => i.overdue).length;
  const unsure = items.filter((i) => i.needsCheck).length;
  return (
    <div>
      <h1>{hello}, {me.name.split(' ')[0]}</h1>
      <p className="lead">
        {emergencies.length > 0 && <a className="late" href={emergencies.length === 1 ? `#/request/${emergencies[0].id}` : filterLink({ show: 'new', priority: 'emergency', who: 'any' })}>{emergencies.length === 1 ? `An emergency${emergencies[0].property ? ` at ${emergencies[0].property.ref}` : ''} is` : `${emergencies.length} emergencies are`} waiting for someone.</a>}{' '}
        {mine.length ? <>You have <a className="link" href={filterLink()}>{plural(mine.length, 'open request')}</a>{late ? `, ${late} of them late` : ', none of them late'}.</> : 'Nothing is assigned to you right now.'}
        {me.covers.length > 0 && ` You cover for ${anyOf(me.covers).replaceAll(' or ', ' and ')}, so their work is in your lists.`}
        {unsure > 0 && <> <a className="link" href={filterLink({ priority: 'check', who: 'any' })}>{plural(unsure, 'priority', 'priorities')} to check</a>.</>}
      </p>
    </div>
  );
}

const FEW = 6;

/** For someone who was away: what happened to their requests, each once with the last thing done. */
function Missed({ from, to, cover, arrived, finished, changes, now, act }) {
  const [all, setAll] = useState(false);
  const counts = [finished && `${plural(finished, 'request')} finished`, arrived && `${plural(arrived, 'new request')} came in`].filter(Boolean).join(', ');
  return (
    <section className="card flush" aria-labelledby="missed-title">
      <div className="card-head">
        <h2 id="missed-title">While you were away</h2>
        <span className="muted small">{date(from)} to {date(to)}, covered by {cover.name}{counts && `. ${counts}`}</span>
        <button type="button" className="button push" onClick={() => act('POST', '/missed/seen', {})}>Got it</button>
      </div>
      {changes.length ? (
        <ul className="activity-feed missed">{(all ? changes : changes.slice(0, FEW)).map((a) => (
          <li key={a.id}>
            <span><a className="strong" href={`#/request/${a.request.id}`}>#{a.request.id} {a.request.summary}</a><span className="muted small block">{activityText(a)}</span></span>
            <span className="n muted small">{when(a.createdAt, now)}</span>
          </li>
        ))}</ul>
      ) : <Empty title="Nothing changed">Nobody needed to touch your requests.</Empty>}
      {!all && changes.length > FEW && <div className="bell-foot"><button type="button" className="button" onClick={() => setAll(true)}>Show all {changes.length}</button></div>}
    </section>
  );
}

/** One row of numbers. Each one opens the list it counts. */
function Numbers({ items, now }) {
  const late = items.filter((i) => i.overdue);
  const unassigned = items.filter((i) => !i.assignee);
  const held = items.filter((i) => i.status === 'waiting');
  const longest = late.reduce((a, b) => (a && a.dueAt < b.dueAt ? a : b), null);
  const heldFor = [['contractor', 'for a vendor'], ['tenant', 'for a tenant'], ['other', 'for another reason']]
    .map(([key, text]) => [held.filter((i) => i.holdReason === key).length, text]).filter(([n]) => n).map(([n, text]) => `${n} ${text}`).join(', ');
  return (
    <section className="card flush numbers" aria-label="Request numbers">
      <a href={filterLink({ who: 'any' })}>
        <span className="number-label">Open</span><span className="number">{items.length}</span>
        {items.length ? <><LevelBar items={items} /><span className="legend">{countByLevel(items).map(([level, n]) => <span key={level}><i className={`fill-${level}`} />{n} {LEVEL_LABEL[level]}</span>)}</span></> : <span className="number-note">Nothing to do</span>}
      </a>
      <a href={filterLink({ show: 'late', who: 'any' })}>
        <span className={`number-label${late.length ? ' late' : ''}`}>{late.length > 0 && <Icon name="warning" size={15} />}Late</span><span className="number">{late.length}</span>
        <span className="number-note">{longest ? `Longest: ${duration(left(longest, now))}` : 'Everything is on time'}</span>
      </a>
      <a href={filterLink({ who: 'none' })}>
        <span className="number-label">Unassigned</span><span className="number">{unassigned.length}</span>
        <span className="number-note">{unassigned.length ? levelSentence(unassigned) : 'Everyone has their work'}</span>
      </a>
      <a href={filterLink({ show: 'on_hold', who: 'any' })}>
        <span className="number-label">On hold</span><span className="number">{held.length}</span>
        <span className="number-note">{held.length ? heldFor : 'Nothing is waiting'}</span>
      </a>
    </section>
  );
}

/**
 * The next request that needs this person, its clock, and the two that follow. First it gets an owner: an employee takes
 * it, the team lead gives it to someone. Then its owner starts it. One the team lead gave away is no longer theirs to act on.
 */
function StartHere({ items, me, staff, now, act, onSimulate }) {
  const [assigning, setAssigning] = useState(null);
  const lead = me.role === 'lead';
  const [r, ...rest] = items.filter((i) => !i.assignee || (i.status === 'new' && isMine(i, me.id)));
  if (!r) return <section className="card span8"><Empty title={lead ? 'Every request has someone' : 'Nothing is waiting for you'}>New ones appear here. <button type="button" className="link" onClick={onSimulate}>Simulate a message</button></Empty></section>;

  const patch = (body, done) => act('PATCH', `/requests/${r.id}`, body, done);
  const verb = DUE_VERB[r.dueType];
  const used = (new Date(now) - new Date(r.receivedAt)) / (new Date(r.dueAt) - new Date(r.receivedAt));
  return (
    <section className="card flush span8 first" aria-labelledby="first-title">
      <div className="card-head"><h2 id="first-title">{r.assignee ? 'Most urgent: start with this one' : lead ? 'Most urgent: assign this one' : 'Most urgent: take this one'}</h2><span className="push"><NeedsCheck r={r} /> <Level level={r.level} /></span></div>
      <div className="first-body">
        <div className="first-text">
          <a className="first-summary" href={`#/request/${r.id}`}>{r.summary}</a>
          <p className="muted">{whyText(r)}</p>
          <ul>
            <li><Icon name="building" size={16} /><span>{r.property ? `${r.property.ref}, ${r.property.address}, ${r.property.city}` : 'No property matched yet'}</span></li>
            <li><Icon name={r.channel} size={16} /><span>{senderName(r)} by {CHANNEL_LABEL[r.channel]}, {ago(r.receivedAt, now)}</span></li>
            <li><Icon name={r.assignee ? 'person' : 'nobody'} size={16} /><span>{r.assignee ? `Assigned to ${r.assignee.name}${r.assignee.coveredBy ? `, away: ${r.assignee.coveredBy.name} covers` : ''}` : 'Nobody assigned yet'}</span></li>
          </ul>
          <div className="actions">
            {r.assignee ? <button type="button" className="button primary" onClick={() => patch({ status: 'in_progress' }, `You started request #${r.id}`)}>Start work</button>
              : lead ? <button type="button" className="button primary" onClick={() => setAssigning(r)}>Assign</button>
              : <button type="button" className="button primary" onClick={() => patch({ assigneeId: me.id }, `Request #${r.id} is yours`)}>Assign to me</button>}
            <a className="button" href={`#/request/${r.id}`}>Open request</a>
          </div>
        </div>
        <div className={`clock level-${r.overdue ? 'emergency' : r.level}`}>
          <span>{r.overdue ? 'Late by' : `Time left to ${verb.toLowerCase()}`}</span>
          <strong className="n">{duration(left(r, now))}</strong>
          <span className="progress" role="img" aria-label={`${Math.min(100, Math.round(used * 100))}% of the time used`}><span style={{ width: `${Math.min(100, used * 100)}%` }} /></span>
          <span className="n small">{verb} by {when(r.dueAt, now)}</span>
        </div>
      </div>
      {rest.length > 0 && (
        <div className="next">
          <h3>After that</h3>
          <ul>{rest.slice(0, 2).map((x) => (
            <li key={x.id}><Level level={x.level} /><a className="el strong" href={`#/request/${x.id}`} title={x.summary}>{x.summary}</a><Due r={x} now={now} /></li>
          ))}</ul>
        </div>
      )}
      {assigning && <AssignTo r={assigning} me={me} staff={staff} onClose={() => setAssigning(null)} act={act} />}
    </section>
  );
}

const Due = ({ r, now }) => <span className={`n small nowrap ${r.overdue ? 'late' : 'muted'}`}>{r.overdue ? dueText(r, now) : `${DUE_VERB[r.dueType]} by ${when(r.dueAt, now)}`}</span>;

/** How many limits fall on each day. Hover or focus a column to see which requests they are. */
function ComingUp({ items, now }) {
  const ahead = items.filter((i) => !i.overdue).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const on = (test) => ahead.filter((i) => test(dayDiff(i.dueAt, now)));
  const date = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return d; };
  const days = [
    { label: 'Today', list: on((d) => d <= 0) },
    ...[1, 2, 3, 4].map((n) => ({ label: `${date(n).toLocaleDateString('en-GB', { weekday: 'short' })} ${date(n).getDate()}`, list: on((d) => d === n) })),
    { label: 'Later', list: on((d) => d > 4) },
  ];
  const today = days[0].list.length;
  const max = Math.max(1, ...days.map((d) => d.list.length));
  return (
    <section className="span4 due-card coming" aria-labelledby="due-title">
      <h2 id="due-title">Coming up</h2>
      <p className="coming-today">{today ? `${today} due today` : 'Nothing more due today'}</p>
      <p className="small">{ahead[0] ? `Next: ${DUE_VERB[ahead[0].dueType].toLowerCase()} #${ahead[0].id} by ${when(ahead[0].dueAt, now)}` : 'No limits ahead'}</p>
      <ul className="due-chart n" aria-label="Open requests by the day of their next limit">
        {days.map(({ label, list }) => (
          <li key={label} tabIndex={list.length ? 0 : undefined}>
            <span className="column"><b>{list.length}</b><i style={{ height: `${(list.length / max) * 100}%` }} /></span><span className="day">{label}</span>
            {list.length > 0 && (
              <span className="tip">
                {list.slice(0, 4).map((r) => <span className="el" key={r.id}>#{r.id} {r.summary}</span>)}
                {list.length > 4 && <span>and {list.length - 4} more</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What just came in, latest first. A request leaves this list when someone starts it. */
function NewRequests({ items, now }) {
  const fresh = items.filter((i) => i.status === 'new');
  const recent = [...fresh].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt) || b.id - a.id).slice(0, 5);
  return (
    <section className="card flush span8" aria-labelledby="new-title">
      <div className="card-head"><h2 id="new-title">New requests <span className="n muted">{fresh.length}</span></h2><span className="muted small">Latest first</span><a className="link push" href={filterLink({ show: 'new', who: 'any' })}>View all new</a></div>
      {recent.length ? (
        <div className="table-wrap"><table className="requests recent">
          <thead><tr><th scope="col">Priority</th><th scope="col">Request</th><th scope="col">Received</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead>
          <tbody>{recent.map((r) => (
            <tr key={r.id}>
              <td><Level level={r.level} /><NeedsCheck r={r} /></td>
              <td>
                <a href={`#/request/${r.id}`} className="el strong" title={r.summary}>{r.summary}</a>
                <span className="el muted">{r.duplicateOf && <b className="tag warn">Possible duplicate of #{r.duplicateOf}</b>}{r.property ? `${r.property.ref}, ` : ''}{senderName(r)}</span>
              </td>
              <td><span className="channel muted" title={CHANNEL_LABEL[r.channel]}><Icon name={r.channel} size={13} />{ago(r.receivedAt, now)}</span></td>
              <td className="n"><span className={r.overdue ? 'late' : ''}>{dueText(r, now)}</span><span className="muted block">to {DUE_VERB[r.dueType].toLowerCase()}</span></td>
              <td><Status request={r} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <Empty title="Nothing new">New requests appear here first.</Empty>}
    </section>
  );
}

/** Everything past a time limit, started or not. Unlike an alert it can't be cleared: it leaves when the work moves on. */
function LateOnes({ items, now }) {
  const late = items.filter((i) => i.overdue).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.dueAt.localeCompare(b.dueAt));
  return (
    <section className="card flush span4 late-card" aria-labelledby="late-title">
      <div className="card-head"><h2 id="late-title">Late: needs attention <span className="n muted">{late.length}</span></h2>{late.length > 0 && <a className="link push" href={filterLink({ show: 'late', who: 'any' })}>View all</a>}</div>
      {late.length ? (
        <ul className="activity-feed late-ones">{late.slice(0, 5).map((r) => (
          <li key={r.id}>
            <span><a className="el strong" href={`#/request/${r.id}`} title={r.summary}>{r.summary}</a><span className="muted small block">{ALERTS[r.dueType]}, {r.assignee ? `${r.assignee.name}${r.assignee.coveredBy ? ` (away, ${r.assignee.coveredBy.name} covers)` : ''}` : 'nobody assigned'}</span></span>
            <span><Level level={r.level} /><span className="late small n block">{dueText(r, now)}</span></span>
          </li>
        ))}</ul>
      ) : <Empty title="Nothing is late">Requests appear here when a time limit passes.</Empty>}
    </section>
  );
}

/** The latest thing that happened to each request, so one request never fills the list. */
function Activity({ entries, now }) {
  const latest = entries.filter((a, i) => entries.findIndex((b) => b.requestId === a.requestId) === i).slice(0, 5);
  if (!latest.length) return <Empty title="Nothing yet">Changes to requests appear here.</Empty>;
  return (
    <ul className="activity-feed">{latest.map((a) => (
      <li key={a.id}>
        <Tile property={a.propertyRef ? { ref: a.propertyRef } : null} />
        <span><a className="strong" href={`#/request/${a.requestId}`}>{a.propertyRef ?? 'No property'}, #{a.requestId}</a><span className="muted small clamp">{activityText(a).replace(/ Base score \d+\.?/, '')}</span></span>
        <span className="n muted small">{dayDiff(a.createdAt, now) === 0 ? time(a.createdAt) : ago(a.createdAt, now)}</span>
      </li>
    ))}</ul>
  );
}
