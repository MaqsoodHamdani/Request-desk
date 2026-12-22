import { useState } from 'react';
import { useData } from './api.js';
import { LEVEL_LABEL, mins, plural } from './format.js';
import { RequestsSkeleton } from './skeletons.jsx';
import { Dialog, Empty, Field, Icon, Level, NotLoaded } from './ui.jsx';
import { toCents } from './decisionDialogs.jsx';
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
          <p className="lead">One day at a time. A day counts the work and the drive: from home to the first visit, between visits and back home. Coordinators choose who goes from the scheduler's list on each request; fixed visits never move by themselves.</p>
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
        <div className="field-grid">{people.map((p) => <Person key={p.id} p={p} people={people} act={act} />)}</div>
      ) : <section className="card"><Empty title="Nobody works that day">Seasonal people work only between their first and last day.</Empty></section>}
    </>
  );
}

function Draft({ visit, proposal, day, people, act }) {
  const { to, moves, fails, reason, expect, hold } = proposal;
  const [vendor, setVendor] = useState(false);
  const choices = people.filter((p) => p.skill === visit.skill);
  return (
    <div className="draft">
      <h3>
        {visit.requestId ? <a href={`#/request/${visit.requestId}`}>{visit.label}</a> : visit.label}
        {visit.level && <Level level={visit.level} />}
        <span className="muted small">{[mins(visit.minutes), visit.zoneLabel].filter(Boolean).join(', ')}</span>
      </h3>
      <p className="muted small">{visit.why}</p>
      {hold && <p className="draft-note"><strong>Hold.</strong> {hold.reason}.</p>}
      {hold && moves.length > 0 && <p className="small">If you send it now:</p>}
      {hold && !moves.length ? null : to ? (
        <>
          {!hold && <p className="draft-note"><strong>Draft.</strong> {reason}.</p>}
          <ol className="moves">
            <li><strong>{visit.label}</strong> <span aria-hidden="true">→</span><span className="sr">to</span> <strong>{to.name}{proposal.day !== day && `, ${dayLabel(proposal.day)}`}</strong></li>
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
          <strong>{reason}.</strong> {visit.level === 'emergency' && 'The team lead has an alert. '}
          {visit.requestId ? 'Send a vendor, or move a fixed visit below to make room.' : 'Move a fixed visit below to make room, or move this one to another day.'}
        </div>
      )}
      {!hold && fails.length > 0 && <ul className="small muted why-not">{fails.map((f) => <li key={f.id}>Not {f.name}: {f.why}</li>)}</ul>}
      <div className="draft-actions">
        {to && <button type="button" className={`button${hold ? '' : ' primary'}`} onClick={() => act('POST', '/field/confirm', { visitId: visit.id, toId: to.id, day: proposal.day, expect },
          `Confirmed: ${to.name} goes${proposal.day !== day ? ` on ${dayLabel(proposal.day)}` : ''}${moves.length ? ` and ${plural(moves.length, 'visit')} moved` : ''}`)}>{hold ? `Send ${to.name} now` : <><Icon name="check" size={15} />Confirm</>}</button>}
        {!to && !hold && visit.requestId && <button type="button" className="button primary" onClick={() => setVendor(true)}>Send a vendor</button>}
        <label className="field inline"><span className="field-label">Or give it to</span>
          <select value="" onChange={(e) => e.target.value && act('PATCH', `/visits/${visit.id}`, { assigneeId: Number(e.target.value) }, 'Given by hand. Nothing else moved')}>
            <option value="">Choose…</option>{choices.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.load.over ? `over by ${mins(p.load.total - p.load.capacity)}` : `${mins(p.load.capacity - p.load.total)} free`})</option>)}
          </select>
        </label>
      </div>
      {vendor && <SendVendor visit={visit} onClose={() => setVendor(false)} act={act} />}
    </div>
  );
}

const keyOf = (c) => `${c.to.id}:${c.day}`;

const lengths = (...extra) => [...new Set([15, 30, 45, 60, 75, 90, 120, 180, 240, ...extra].filter(Boolean))].sort((a, b) => a - b);

/**
 * Assign someone: the scheduler's estimate of how long the job takes, then everyone who could go, how busy they are,
 * what it adds and what would move. The recommended one comes first and is chosen; the person who owns the request
 * confirms. With a request and no visit yet, confirming makes the visit and places it in one go.
 */
export function ChooseWho({ visitId, r, onClose, act }) {
  const [length, setLength] = useState(r?.estimate?.minutes ?? null);
  const { data, error } = useData(visitId ? `/visits/${visitId}/choices` : `/requests/${r.id}/field-choices${length ? `?minutes=${length}` : ''}`);
  const [picked, setPicked] = useState(null);
  const [vendor, setVendor] = useState(null);
  const [busy, setBusy] = useState(false);
  const c = data && (data.choices.find((x) => keyOf(x) === picked) ?? data.choices[0]);
  const minutes = visitId ? data?.visit.minutes : (length ?? data?.minutes);
  const est = visitId ? null : (data?.estimate ?? r.estimate);
  const toast = (x) => `${x.to.name} goes, ${dayLabel(x.day)}${x.moves.length ? `. ${plural(x.moves.length, 'visit')} rescheduled` : ''}`;
  async function confirm() {
    setBusy(true);
    const done = visitId
      ? await act('POST', '/field/confirm', { visitId, toId: c.to.id, day: c.day, expect: c.expect }, toast(c))
      : await act('POST', `/requests/${r.id}/visits`, { minutes, choice: { toId: c.to.id, day: c.day, expect: c.expect } }, toast(c));
    if (done) onClose(); else setBusy(false);
  }
  /** Not sent now: the visit waits on the list, for more work there or for a vendor. */
  async function leave(then) {
    setBusy(true);
    const v = visitId ? data.visit : await act('POST', `/requests/${r.id}/visits`, { minutes }, then === 'vendor' ? null : 'Waiting for more work there. The scheduler suggests someone when there is');
    setBusy(false);
    if (!v) return;
    if (then === 'vendor') setVendor(v === true ? data.visit : v); else onClose();
  }
  if (vendor) return <SendVendor visit={vendor} onClose={onClose} act={act} />;
  return (
    <Dialog title="Assign someone" subtitle={data ? `${data.visit.label}. The scheduler recommends the first; choose another if you know better.` : 'Asking the scheduler…'}
      onClose={onClose} onSubmit={() => c && !busy && confirm()}
      footer={<>
        <button type="button" className="button" onClick={onClose}>Not now</button>
        {data?.hold && !visitId && <button type="button" className="button" disabled={busy} onClick={() => leave('wait')}>Wait for more work there</button>}
        {c ? <button type="submit" className="button primary" disabled={busy}><Icon name="check" size={15} />Confirm {c.to.name}</button>
          : data && data.visit.requestId && <button type="button" className="button primary" disabled={busy} onClick={() => leave('vendor')}>Send a vendor</button>}
      </>}>
      {minutes != null && (
        <div className="estimate-bar">
          <span className="estimate-label">Time to get it done</span>
          <strong className="estimate-time">About {mins(minutes)}</strong>
          <span className="muted small">{visitId ? 'As planned for this visit' : est?.from ? `The scheduler's estimate: the usual for ${r.categoryLabel ?? 'this kind of job'}, from ${plural(est.from, 'finished visit')}` : `No past visits for ${r.categoryLabel ?? 'this kind of job'} yet: the scheduler starts with ${mins(est?.minutes ?? minutes)}`}</span>
          {!visitId && (
            <label className="estimate-change"><span className="sr">Change the time</span>
              <select value={minutes} onChange={(e) => { setLength(Number(e.target.value)); setPicked(null); }}>{lengths(est?.minutes, minutes).map((m) => <option key={m} value={m}>{mins(m)}</option>)}</select>
            </label>
          )}
        </div>
      )}
      {!data ? (error ? <p role="alert">{error.message}</p> : <p className="muted">Checking everyone's day…</p>) : (
        <>
          {data.hold && <p className="draft-note"><strong>The scheduler suggests waiting.</strong> {data.hold.reason}. Or assign someone now:</p>}
          {data.choices.length > 0 && <h3 className="who-heading">Who goes</h3>}
          {data.choices.length ? (
            <ul className="assign-list who-list">{data.choices.map((x, i) => (
              <li key={keyOf(x)}>
                <button type="button" className="choice" aria-pressed={keyOf(x) === keyOf(c)} onClick={() => setPicked(keyOf(x))}>
                  <span>
                    <span className="strong">{x.to.name}{x.day !== data.planDay ? `, ${dayLabel(x.day)}` : ''}</span>
                    {i === 0 && <span className="tag good">Recommended</span>}
                    <span className={`tag${x.moves.length ? '' : ' good'}`}>{x.moves.length ? `Fits if ${plural(x.moves.length, 'visit')} ${x.moves.length === 1 ? 'moves' : 'move'}` : 'Fits'}</span>
                    <span className="muted small block">
                      {plural(x.visits, 'visit')} {x.day === data.planDay ? 'that day' : `on ${dayLabel(x.day)}`}, {mins(Math.max(0, x.free))} free{x.zones.length ? `, working in ${x.zones.join(' and ')}` : `, starts from ${x.home}`}. Adds {x.drive ? mins(x.drive) : 'no'} driving.
                    </span>
                    <span className="small block">{x.reason}.</span>
                  </span>
                </button>
                {keyOf(x) === keyOf(c) && x.moves.length > 0 && (
                  <ol className="moves">{x.moves.map((m) => (
                    <li key={m.visitId}>{m.label} <span aria-hidden="true">→</span><span className="sr">to</span> <strong>{m.toName ?? 'nobody yet'}{m.day !== x.day && `, ${dayLabel(m.day)}`}</strong>
                      <span className="muted small block">{m.reason}</span></li>
                  ))}</ol>
                )}
              </li>
            ))}</ul>
          ) : (
            <div className="no-plan" role="alert"><strong>{data.reason}.</strong> Send a vendor instead: the cost goes through the spending rules. Fixed visits are never moved.</div>
          )}
          {data.fails.length > 0 && <ul className="small muted why-not">{data.fails.map((f) => <li key={f.id}>Not {f.name}: {f.why}</li>)}</ul>}
        </>
      )}
    </Dialog>
  );
}

/** The field team is full: an outside vendor, decided like any other spending. */
function SendVendor({ visit, onClose, act }) {
  const { data: options } = useData('/options');
  const [form, setForm] = useState({ vendorId: '', cost: '' });
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const sent = await act('POST', `/visits/${visit.id}/vendor`, { vendorId: Number(form.vendorId), costCents: toCents(form.cost) },
      ({ decision }) => (decision.status === 'waiting' ? 'Vendor chosen. The spending waits for the team lead on Decisions' : 'Vendor chosen. A rule approved the spending'));
    if (sent) onClose(); else setBusy(false);
  }
  return (
    <Dialog title="Send a vendor" subtitle={`${visit.label}. The cost is a spending decision: a rule may approve it, otherwise the team lead decides.`} onClose={onClose} onSubmit={send}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Send vendor</button></>}>
      <Field label="Vendor">
        <select required value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value })} autoFocus>
          <option value="">Choose…</option>{options?.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.cities}</option>)}
        </select>
      </Field>
      <Field label="Total cost in euros"><input inputMode="decimal" required value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></Field>
    </Dialog>
  );
}

/** Fixed visits never move by themselves: the team lead moves one, and says why. */
const changeText = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Changing the plan by hand: another person or day, with a reason, until the visit's cut-off. A fixed visit keeps its window. */
function ChangePlan({ visit, people, onClose, act }) {
  const [form, setForm] = useState({ assigneeId: String(visit.assigneeId ?? ''), day: visit.day, reason: '' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const moved = await act('PATCH', `/visits/${visit.id}`, { assigneeId: Number(form.assigneeId) || null, day: form.day, reason: form.reason }, 'Plan changed. The reason is in the log');
    if (moved) onClose(); else setBusy(false);
  }
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <Dialog title="Change the plan" subtitle={`${visit.label}. ${visit.fixed ? `Fixed, ${visit.windowFrom}–${visit.windowTo}: the window stays; the person or the day changes. ` : ''}${visit.changeBy ? `Can change until ${changeText(visit.changeBy)}. ` : ''}The new person must have room that day.`} onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Change it</button></>}>
      <div className="two">
        <Field label="Who">
          <select value={form.assigneeId} onChange={set('assigneeId')}><option value="">Nobody yet</option>{people.filter((p) => p.skill === visit.skill).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </Field>
        <Field label="Day"><input type="date" required value={form.day} onChange={set('day')} /></Field>
      </div>
      <Field label="Why" hint="Goes in the log."><textarea required minLength={5} rows={2} value={form.reason} onChange={set('reason')} autoFocus /></Field>
    </Dialog>
  );
}

function Person({ p, people, act }) {
  const [moving, setMoving] = useState(null);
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
      {load.clash && <p className="small late" role="alert">These can't all be done inside their windows: {load.clash.join(' and ')}. Move one.</p>}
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
                {s.took != null && <span className="muted small">took {mins(s.took)} of {mins(s.minutes)}</span>}
                {s.finishedAt ? <span className="tag good">Done</span> : s.arrivedAt ? <><span className="tag">On site</span><button type="button" className="button small-button" onClick={() => act('POST', `/visits/${s.id}/finished`, undefined, 'Marked done')}>Done</button></>
                  : <button type="button" className="button small-button" onClick={() => act('POST', `/visits/${s.id}/arrived`, undefined, `${p.name} is on site`)}>On site</button>}
                {!s.locked && <button type="button" className="button small-button" onClick={() => setMoving(s)}>Change</button>}
              </span>
            </li>
          ))}
        </ol>
      ) : <p className="muted small">Nothing planned.</p>}
      {moving && <ChangePlan visit={moving} people={people} onClose={() => setMoving(null)} act={act} />}
    </section>
  );
}

/** On a request's page: its field visits, and sending someone. */
export function RequestVisits({ r, canEdit, lead, act }) {
  const [choosing, setChoosing] = useState(null);
  const [changing, setChanging] = useState(null);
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
              <span className="block">{v.vendor?.waiting ? `${v.vendor.name}, once the cost is approved` : v.vendor ? `Handed to ${v.vendor.name}: the field team had no room` : !open && !v.arrivedAt ? 'Not needed any more: the request is done' : v.assignee ? v.assignee.name : v.back ? `Sent back: ${v.back.reason}` : 'Waiting for someone'}</span>
              <span className="muted small block">Due {new Date(v.dueAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{v.dueSet ? ', set by the team lead' : ', when the request must be finished'}</span>
              {v.finishedAt ? <span className="tag good">Done</span> : v.arrivedAt ? <span className="tag">On site</span> : null}
              {v.took != null && <span className="muted small block">Took {mins(v.took)}, estimated {mins(v.minutes)}</span>}
              {canEdit && open && !v.assignee && !v.vendor && !v.finishedAt && <button type="button" className="button small-button" onClick={() => setChoosing({ visitId: v.id })}>Assign someone</button>}
              {canEdit && open && v.assignee && !v.locked && (v.changeOpen
                ? <span className="muted small block">Can change until {changeText(v.changeBy)} <button type="button" className="link" onClick={() => setChanging(v)}>Change the plan</button></span>
                : <span className="muted small block">Too late to change the plan: {v.fixed ? 'a fixed visit changes until a day before its window' : 'a visit changes until 18:00 the evening before'}.</span>)}
              {canEdit && open && v.assignee && !v.finishedAt && (
                <span className="stop-state">
                  {!v.arrivedAt && <button type="button" className="button small-button" onClick={() => act('POST', `/visits/${v.id}/arrived`, undefined, `${v.assignee.name} is on site`)}>On site</button>}
                  <button type="button" className="button small-button" onClick={() => act('POST', `/visits/${v.id}/finished`, undefined, 'Marked done')}>Done</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Nobody from the field team has been sent.</p>}
      {/* Nobody sent yet, or the field team said it needs another visit. A waiting visit has its own button. */}
      {canEdit && open && r.fieldTeam && r.visits.every((v) => v.finishedAt) && r.visits.length > 0 && !r.visits.some((v) => v.back) && (
        <p className="muted small">The field team is done. Mark the request as done once it is fixed.</p>
      )}
      {canEdit && open && r.fieldTeam && r.visits.every((v) => v.finishedAt) && (!r.visits.length || r.visits.some((v) => v.back)) && (
        <button type="button" className="button primary" onClick={() => setChoosing({ r })}><Icon name="person" size={15} />Assign someone</button>
      )}
      {choosing && <ChooseWho {...choosing} onClose={() => setChoosing(null)} act={act} />}
      {changing && <ChangePlan visit={changing} people={r.fieldPeople ?? []} onClose={() => setChanging(null)} act={act} />}
      {r.level === 'emergency' && open && <p className="muted small">{LEVEL_LABEL.emergency}: someone must be on site within {ON_SITE_HOURS} hours of it arriving.</p>}
    </section>
  );
}
