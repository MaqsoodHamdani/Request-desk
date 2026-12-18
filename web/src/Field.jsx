import { useState } from 'react';
import { useData } from './api.js';
import { LEVEL_LABEL, mins, plural } from './format.js';
import { RequestsSkeleton } from './skeletons.jsx';
import { Empty, Icon, Level, NotLoaded } from './ui.jsx';
import { ON_SITE_HOURS } from '../../server/domain/weights.js';

// Visit days are plain dates: read them at noon so no timezone shifts them a day.
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shift = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The field team's day, for the team lead: each person's load, and a draft for each visit waiting for someone. */
export function FieldTeam({ act }) {
  const [chosen, setChosen] = useState(null);
  const { data, error } = useData(`/field${chosen ? `?day=${chosen}` : ''}`);
  if (!data) return error ? <NotLoaded error={error} /> : <RequestsSkeleton what="the field team's day" />;
  const { day, today, people, waiting } = data;
  const go = (d) => setChosen(d === today ? null : d);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Field team</h1>
          <p className="lead">One day at a time. A day counts the work and the drive: from home to the first visit, between visits and back home. Fixed visits never move. A draft changes nothing until you confirm it.</p>
        </div>
        <div className="filters" role="group" aria-label="Day">
          <button type="button" className="button" onClick={() => go(shift(day, -1))} aria-label="Day before">‹</button>
          <input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
          <button type="button" className="button" onClick={() => go(shift(day, 1))} aria-label="Day after">›</button>
          {day !== today && <button type="button" className="button" onClick={() => go(today)}>Today</button>}
        </div>
      </div>

      {waiting.length > 0 && (
        <section className="card" aria-labelledby="waiting-title">
          <h2 id="waiting-title">Waiting for someone, {dayLabel(day)}</h2>
          {waiting.map((w) => <Draft key={w.visit.id} {...w} day={day} people={people} act={act} />)}
        </section>
      )}

      <h2 className="section-title">{dayLabel(day)}{day === today && ' (today)'}: {plural(people.length, 'person', 'people')} working</h2>
      {people.length ? (
        <div className="field-grid">{people.map((p) => <Person key={p.id} p={p} act={act} />)}</div>
      ) : <section className="card"><Empty title="Nobody works that day">Seasonal people work only between their first and last day.</Empty></section>}
    </>
  );
}

function Draft({ visit, proposal, day, people, act }) {
  const { to, moves, fails, reason, expect } = proposal;
  const choices = people.filter((p) => p.skill === visit.skill);
  return (
    <div className="draft">
      <h3>
        {visit.requestId ? <a href={`#/request/${visit.requestId}`}>{visit.label}</a> : visit.label}
        {visit.level && <Level level={visit.level} />}
        <span className="muted small">{mins(visit.minutes)}, {visit.zoneLabel}</span>
      </h3>
      {to ? (
        <>
          <p className="draft-note"><strong>Draft.</strong> {reason}.</p>
          <ol className="moves">
            <li><strong>{visit.label}</strong> <span aria-hidden="true">→</span><span className="sr">to</span> <strong>{to.name}</strong></li>
            {moves.map((m) => (
              <li key={m.visitId}>
                {m.label} <span aria-hidden="true">→</span><span className="sr">to</span> <strong>{m.toName ?? 'nobody yet'}{m.day !== day && `, ${dayLabel(m.day)}`}</strong>
                <span className="muted small block">{m.reason}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <div className="no-plan" role="alert">
          <strong>{reason}.</strong> The team lead has an alert. Send a vendor{visit.requestId ? <> from <a href={`#/request/${visit.requestId}`}>the request</a></> : ''}, or move a fixed visit by hand.
        </div>
      )}
      {fails.length > 0 && <ul className="small muted why-not">{fails.map((f) => <li key={f.id}>Not {f.name}: {f.why}</li>)}</ul>}
      <div className="draft-actions">
        {to && <button type="button" className="button primary" onClick={() => act('POST', '/field/confirm', { visitId: visit.id, expect },
          `Confirmed: ${to.name} goes${moves.length ? ` and ${plural(moves.length, 'visit')} moved` : ''}`)}><Icon name="check" size={15} />Confirm</button>}
        <label className="field inline"><span className="field-label">Or give it to</span>
          <select value="" onChange={(e) => e.target.value && act('PATCH', `/visits/${visit.id}`, { assigneeId: Number(e.target.value) }, 'Given by hand. Nothing else moved')}>
            <option value="">Choose…</option>{choices.map((p) => <option key={p.id} value={p.id}>{p.name} ({mins(p.load.capacity - p.load.total)} free)</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

function Person({ p, act }) {
  const { load } = p;
  return (
    <section className="card person-day" aria-label={p.name}>
      <div className="card-title-row">
        <h3>{p.name}</h3>
        {load.over ? <span className="tag bad">Over by {mins(load.total - load.capacity)}</span> : <span className="tag">{mins(load.capacity - load.total)} free</span>}
      </div>
      <p className="muted small">{p.skill === 'cleaning' ? 'Cleaning' : 'Maintenance'}, from {p.zoneLabel}{p.endsOn && `, seasonal until ${dayLabel(p.endsOn)}`}</p>
      <p className="small">{mins(load.total)} of {mins(load.capacity)} planned, {mins(load.travel)} of it driving</p>
      <span className={`load${load.over ? ' over' : ''}`} role="img" aria-label={`${Math.round((load.total / load.capacity) * 100)}% of the day planned`}>
        <span style={{ width: `${Math.min(100, (load.work / load.capacity) * 100)}%` }} />
        <span className="drive" style={{ width: `${Math.max(0, Math.min(100 - (load.work / load.capacity) * 100, (load.travel / load.capacity) * 100))}%` }} />
      </span>
      {p.stops.length ? (
        <ol className="stops">
          {p.stops.map((s) => (
            <li key={s.id}>
              <span className="muted small block">{mins(s.travelBefore)} drive</span>
              <span className="stop-head">
                {s.requestId ? <a className="strong" href={`#/request/${s.requestId}`}>{s.label}</a> : <strong>{s.label}</strong>}
                {s.level && <Level level={s.level} />}
              </span>
              <span className="muted small block">{mins(s.minutes)}. {s.why}</span>
              <span className="stop-state">
                {s.finishedAt ? <span className="tag good">Done</span> : s.arrivedAt ? <><span className="tag">On site</span><button type="button" className="button small-button" onClick={() => act('POST', `/visits/${s.id}/finished`, undefined, 'Marked done')}>Done</button></>
                  : <button type="button" className="button small-button" onClick={() => act('POST', `/visits/${s.id}/arrived`, undefined, `${p.name} is on site`)}>On site</button>}
              </span>
            </li>
          ))}
        </ol>
      ) : <p className="muted small">Nothing planned.</p>}
    </section>
  );
}

/** On a request's page: its field visits, and sending someone. */
export function RequestVisits({ r, canEdit, lead, act }) {
  const [sending, setSending] = useState(false);
  const [length, setLength] = useState(r.level === 'emergency' ? 90 : 60);
  if (!r.fieldTeam && !r.visits.length) return null;
  const open = r.status !== 'closed';
  return (
    <section className="card">
      <div className="card-title-row"><h2>Field team</h2>{lead && <a className="link" href="#/field">Open the day</a>}</div>
      {r.visits.length ? (
        <ul className="visits">
          {r.visits.map((v) => (
            <li key={v.id}>
              <strong>{dayLabel(v.day)}, {mins(v.minutes)}</strong>
              <span className="block">{v.assignee ? v.assignee.name : 'Waiting for someone: the team lead places it'}</span>
              <span className="muted small block">Due {new Date(v.dueAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{v.dueSet ? ', set by the team lead' : ', when the request must be finished'}</span>
              {v.finishedAt ? <span className="tag good">Done</span> : v.arrivedAt ? <span className="tag">On site</span> : null}
              {canEdit && v.assignee && !v.finishedAt && (
                <span className="stop-state">
                  {!v.arrivedAt && <button type="button" className="button small-button" onClick={() => act('POST', `/visits/${v.id}/arrived`, undefined, `${v.assignee.name} is on site`)}>On site</button>}
                  <button type="button" className="button small-button" onClick={() => act('POST', `/visits/${v.id}/finished`, undefined, 'Marked done')}>Done</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Nobody from the field team has been sent.</p>}
      {canEdit && open && r.fieldTeam && (sending ? (
        <div className="send-row">
          <label className="field inline"><span className="field-label">It takes about</span>
            <select value={length} onChange={(e) => setLength(Number(e.target.value))}>{[30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{mins(m)}</option>)}</select>
          </label>
          <button type="button" className="button primary" onClick={async () => { if (await act('POST', `/requests/${r.id}/visits`, { minutes: length }, 'Visit added for today. The team lead places it')) setSending(false); }}>Send today</button>
          <button type="button" className="button" onClick={() => setSending(false)}>Cancel</button>
        </div>
      ) : <button type="button" className="button" onClick={() => setSending(true)}>Send someone</button>)}
      {r.level === 'emergency' && open && <p className="muted small">{LEVEL_LABEL.emergency}: someone must be on site within {ON_SITE_HOURS} hours of it arriving.</p>}
    </section>
  );
}
