import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import { Refresh, api, useData } from './api.js';
import { mins, plural } from './format.js';
import { Avatar, Dialog, Field, Icon, Level, Logo } from './ui.jsx';

const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const longDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const live = (v) => !v.notNeeded;
const pct = (n, of) => `${Math.min(100, Math.round((n / Math.max(1, of)) * 100))}%`;

/**
 * A field person's own page. Dashboard: today at a glance, what is next, today's route and the week ahead.
 * My week: each day's visits in driving order, what they need at the door, and On site, Done, Needs another visit
 * and Can't make it. It reads the same data as the office, so each side sees the other's changes within a second.
 */
export function FieldPortal({ who, onOut }) {
  const { data, error } = useData('/my-visits');
  const { refresh } = useContext(Refresh);
  const [page, setPage] = useState('dashboard');
  const [shown, setShown] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);

  async function act(method, path, body, text) {
    try {
      await api(method, path, body);
      setToast({ text });
      return true;
    } catch (err) {
      setToast({ text: err.message, bad: true });
      return false;
    } finally {
      refresh();
    }
  }
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const openDay = (i) => { setShown(i); setPage('week'); };

  return (
    <div className="shell portal">
      <nav className="side" aria-label="Main">
        <div className="side-top">
          <span className="brand"><Logo /><span><strong>Atlântico</strong><small>Field team</small></span></span>
        </div>
        <p className="nav-head">My work</p>
        <button type="button" className="nav-item" aria-current={page === 'dashboard' ? 'page' : undefined} onClick={() => setPage('dashboard')}><Icon name="grid" /><span className="nav-label">Dashboard</span></button>
        <button type="button" className="nav-item" aria-current={page === 'week' ? 'page' : undefined} onClick={() => setPage('week')}>
          <Icon name="calendar" /><span className="nav-label">My week</span>
          {data && <span className="n nav-count">{data.days.reduce((n, d) => n + d.visits.filter((v) => live(v) && !v.finishedAt).length, 0)}</span>}
        </button>
        <div className="acting" title={`Signed in as ${who.name}`}>
          <Avatar name={who.name} size={36} />
          <span><span className="sr">Signed in as</span><strong className="el">{who.name}</strong><small>Field team{data ? `, from ${data.home}` : ''}</small></span>
          <button type="button" className="quiet plain sign-out" aria-label="Sign out" title="Sign out" onClick={async () => { await api('POST', '/logout').catch(() => {}); onOut(); }}><Icon name="logout" size={18} /></button>
        </div>
      </nav>
      <div className="main">
        <header className="top">
          <p className="top-title">{page === 'dashboard' ? 'Dashboard' : 'My week'}</p>
          {data && <span className="n date"><Icon name="calendar" size={16} />{longDay(data.today)}</span>}
        </header>
        {error && <p className="offline" role="alert">{error.message}</p>}
        {data && (
          <main>
            {page === 'dashboard'
              ? <Overview data={data} who={who} onDay={openDay} onDialog={setDialog} act={act} />
              : <Week data={data} shown={shown} onShown={setShown} onDialog={setDialog} act={act} />}
          </main>
        )}
      </div>
      {dialog && <Report {...dialog} onClose={() => setDialog(null)} act={act} />}
      <div className="toasts" role="status" aria-live="polite">{toast && <Toast toast={toast} />}</div>
    </div>
  );
}

/** Today at a glance: the numbers, the next visit, the route, the week and what the office changed. */
function Overview({ data, who, onDay, onDialog, act }) {
  const today = data.days[0];
  const visits = today.visits.filter(live);
  const done = visits.filter((v) => v.finishedAt).length;
  const next = visits.find((v) => !v.finishedAt);
  const week = data.days.reduce((n, d) => n + d.visits.filter(live).length, 0);
  const busyDays = data.days.filter((d) => d.visits.some(live)).length;
  const free = today.load.capacity - today.load.total;
  return (
    <>
      <div>
        <h1>Hello, {who.name.split(' ')[0]}</h1>
        <p className="lead">{visits.length ? `${plural(visits.length, 'visit')} today${done ? `, ${done} done` : ''}. ${next ? `Next: ${next.title} at ${next.property.ref}.` : 'All done for today.'}` : 'Nothing planned for you today.'}</p>
      </div>
      <section className="card flush numbers even" aria-label="Today in numbers">
        <div><span className="number-label">Today</span><span className="number">{visits.length}</span><span className="number-note">{visits.length ? `${done} done, ${visits.length - done} to go` : 'A free day'}</span></div>
        <div><span className="number-label">Work</span><span className="number">{mins(today.load.work)}</span>
          <span className="meter" aria-hidden="true"><span style={{ width: pct(today.load.total, today.load.capacity) }} /></span>
          <span className="number-note">{free >= 0 ? `${mins(free)} free of your ${data.hours}h` : `${mins(-free)} over your ${data.hours}h`}</span></div>
        <div><span className="number-label">Driving</span><span className="number">{mins(today.load.travel)}</span><span className="number-note">From {data.home}, in driving order</span></div>
        <div><span className="number-label">This week</span><span className="number">{week}</span><span className="number-note">{plural(week, 'visit')} over {plural(busyDays, 'day')}</span></div>
      </section>
      <div className="grid start">
        <div className="span8 portal-col">
          <section className="portal-col" aria-labelledby="next-title">
          <h2 id="next-title" className="section-title">Next up</h2>
          {next ? <ol className="portal-visits"><Visit v={next} today onDialog={onDialog} act={act} /></ol>
            : <div className="card"><p className="muted">{visits.length ? 'Everything for today is done. Well done.' : 'Nothing planned for today.'}</p></div>}
          </section>
          {data.changes.length > 0 && (
            <section className="card flush" aria-labelledby="changes-title">
              <div className="card-head"><h2 id="changes-title">From the office</h2><span className="muted small push">Last 24 hours</span></div>
              <ul className="portal-changes">{data.changes.map((c, i) => (
                <li key={i}><span className={`tag${c.what === 'New for you' ? ' good' : ''}`}>{c.what}</span> <span>{c.reason}</span> <span className="muted small block">{dayLabel(c.at.slice(0, 10))}, {clock(c.at)}</span></li>
              ))}</ul>
            </section>
          )}
        </div>
        <div className="span4 portal-col">
          <section className="card flush" aria-labelledby="route-title">
            <div className="card-head"><h2 id="route-title">Today's route</h2><button type="button" className="link push" onClick={() => onDay(0)}>Open</button></div>
            {today.visits.length ? (
              <ol className="portal-route">{today.visits.map((v) => (
                <li key={v.id} className={v.finishedAt || v.notNeeded ? 'done' : v === next ? 'now' : ''}>
                  <span className="n stop-no">{v.i != null ? v.i + 1 : '–'}</span>
                  <span className="el"><span className="strong el block">{v.title}</span><span className="muted small">{v.property.ref}, {v.fixed ? `${v.windowFrom}–${v.windowTo}` : 'any time'}{v.travelBefore ? `, ${mins(v.travelBefore)} drive` : ''}</span></span>
                  {v.finishedAt ? <span className="tag good">Done</span> : v.arrivedAt ? <span className="tag">On site</span> : v.notNeeded ? <span className="tag">Not needed</span> : v.level && <Level level={v.level} />}
                </li>
              ))}</ol>
            ) : <p className="muted small pad">Nothing today.</p>}
          </section>
          <section className="card flush" aria-labelledby="week-title">
            <div className="card-head"><h2 id="week-title">The week</h2></div>
            <ul className="portal-week">{data.days.map((d, i) => {
              const n = d.visits.filter(live).length;
              return (
                <li key={d.day}>
                  <button type="button" onClick={() => onDay(i)}>
                    <span className="strong">{i === 0 ? 'Today' : dayLabel(d.day)}</span>
                    <span className="meter" aria-hidden="true"><span style={{ width: pct(d.load.total, d.load.capacity) }} /></span>
                    <span className="n small muted">{n ? `${plural(n, 'visit')}, ${mins(d.load.total)}` : 'Free'}</span>
                  </button>
                </li>
              );
            })}</ul>
          </section>
        </div>
      </div>
    </>
  );
}

/** Each day's visits in driving order, with everything needed at the door. */
function Week({ data, shown, onShown, onDialog, act }) {
  const day = data.days[shown];
  const visits = day.visits.filter(live);
  return (
    <>
      <nav className="portal-days" aria-label="Day">{data.days.map((d, i) => (
        <button key={d.day} type="button" aria-pressed={i === shown} onClick={() => onShown(i)}>
          <span className="small muted">{i === 0 ? 'Today' : new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span>
          <span className="strong">{new Date(`${d.day}T12:00:00Z`).getUTCDate()}</span>
          <span className="n small muted">{d.visits.filter(live).length || '–'}</span>
        </button>
      ))}</nav>
      <div className="page-head"><div>
        <h1>{shown === 0 ? 'Today' : longDay(day.day)}</h1>
        <p className="lead">{visits.length ? `${plural(visits.length, 'visit')}, ${mins(day.load.work)} of work and ${mins(day.load.travel)} of driving, of your ${data.hours}h.` : 'Nothing planned for you this day.'}</p>
      </div></div>
      <ol className="portal-visits">{day.visits.map((v) => <Visit key={v.id} v={v} today={day.day === data.today} onDialog={onDialog} act={act} />)}</ol>
    </>
  );
}

function Toast({ toast }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.hidePopover(); ref.current.showPopover(); }, [toast]);
  return <p ref={ref} popover="manual" className={toast.bad ? 'bad' : ''}>{toast.text}</p>;
}

function Visit({ v, today, onDialog, act }) {
  const open = !v.notNeeded && !v.finishedAt;
  return (
    <li className={`card portal-visit${v.notNeeded || v.finishedAt ? ' done' : ''}`}>
      <div className="card-title-row">
        <h3>{v.i != null && <span className="n muted">{v.i + 1}. </span>}{v.title}{v.level && <Level level={v.level} />}</h3>
        <span className="strong">{v.fixed ? `${v.windowFrom}–${v.windowTo}` : 'Any time'}, {mins(v.minutes)}</span>
      </div>
      <p className="small">{v.property.address} <span className="muted">({v.property.ref}, {v.zoneLabel}{v.travelBefore != null ? `, ${mins(v.travelBefore)} drive before` : ''})</span></p>
      {v.notNeeded && <p className="draft-note">No longer needed: the request is done. Don't go.</p>}
      {v.problem && (
        <div className="portal-problem">
          <p><strong>{v.problem.summary}</strong></p>
          {v.problem.message !== v.problem.summary && <blockquote className="small">{v.problem.message}</blockquote>}
          {v.problem.tenant && <p className="small">Tenant: {v.problem.tenant.name}{v.problem.tenant.phone && <>, <a className="link" href={`tel:${v.problem.tenant.phone}`}>{v.problem.tenant.phone}</a></>}</p>}
        </div>
      )}
      <dl className="portal-place small">
        {v.place.access && <><dt>Access</dt><dd>{v.place.access}</dd></>}
        {v.place.shutoff && <><dt>Shut-offs</dt><dd>{v.place.shutoff}</dd></>}
        {v.place.heating && <><dt>Heating</dt><dd>{v.place.heating}</dd></>}
        {v.place.notes.map((n, i) => <Fragment key={i}><dt>Note</dt><dd>{n}</dd></Fragment>)}
      </dl>
      {v.finishedAt ? <p className="small"><span className="tag good">Done</span>{v.took != null && ` Took ${mins(v.took)}, estimated ${mins(v.minutes)}.`}</p>
        : open && (
          <div className="draft-actions">
            {!v.arrivedAt ? <button type="button" className="button primary" disabled={!today} title={today ? undefined : 'On the day'} onClick={() => act('POST', `/visits/${v.id}/arrived`, {}, 'On site. The office can see it')}>On site</button>
              : <span className="tag">On site since {clock(v.arrivedAt)}</span>}
            {v.arrivedAt && <button type="button" className="button primary" onClick={() => onDialog({ v, kind: 'done' })}>Done</button>}
            {v.arrivedAt && v.requestId && <button type="button" className="button" onClick={() => onDialog({ v, kind: 'again' })}>Needs another visit</button>}
            {!v.arrivedAt && v.requestId && <button type="button" className="button" onClick={() => onDialog({ v, kind: 'cant' })}>Can't make it</button>}
          </div>
        )}
    </li>
  );
}

const REPORTS = {
  done: { title: 'Done', label: 'What did you do? (optional)', button: 'Mark as done', toast: 'Done. The office can see it' },
  again: { title: 'Needs another visit', label: 'Why? What is needed?', button: 'Send it back', toast: 'Sent back. The office will send someone again' },
  cant: { title: "Can't make it", label: 'Why?', button: 'Send it back', toast: "Sent back. It's off your day, and the office has an alert" },
};

/** Done with a note, or a visit sent back to the office with a reason. */
function Report({ v, kind, onClose, act }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const r = REPORTS[kind];
  async function send() {
    setBusy(true);
    const ok = kind === 'done' ? await act('POST', `/visits/${v.id}/finished`, { note: text.trim() || null }, r.toast)
      : await act('POST', `/visits/${v.id}/back`, { reason: text, again: kind === 'again' }, r.toast);
    if (ok) onClose(); else setBusy(false);
  }
  return (
    <Dialog narrow title={r.title} subtitle={v.label} onClose={onClose} onSubmit={send}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{r.button}</button></>}>
      <Field label={r.label}><textarea rows={3} required={kind !== 'done'} minLength={kind === 'done' ? undefined : 5} maxLength={kind === 'done' ? 500 : 300} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></Field>
    </Dialog>
  );
}
