import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import { Refresh, api, useData } from './api.js';
import { mins, plural } from './format.js';
import { Dialog, Field, Icon, Level, Logo } from './ui.jsx';

const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/**
 * A field person's own page: their visits for the week in driving order, what they need at the door, and On site,
 * Done, Needs another visit and Can't make it. It reads the same data as the office, so each side sees the other's
 * changes within a second.
 */
export function FieldPortal({ who, onOut }) {
  const { data, error } = useData('/my-visits');
  const { refresh } = useContext(Refresh);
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

  const day = data?.days[shown];
  return (
    <div className="portal">
      <header className="portal-head">
        <Logo />
        <span><strong>{who.name}</strong><small>Field team{data ? `, from ${data.home}` : ''}</small></span>
        <button type="button" className="quiet plain sign-out" aria-label="Sign out" title="Sign out" onClick={async () => { await api('POST', '/logout').catch(() => {}); onOut(); }}><Icon name="logout" size={18} /></button>
      </header>
      {error && <p className="offline" role="alert">{error.message}</p>}
      {data && (
        <main>
          {data.changes.length > 0 && (
            <section className="card" aria-labelledby="changes-title">
              <h2 id="changes-title">Changed in the last day</h2>
              <ul className="portal-changes">{data.changes.map((c, i) => (
                <li key={i}><span className={`tag${c.what === 'New for you' ? ' good' : ''}`}>{c.what}</span> {c.reason} <span className="muted small">{dayLabel(c.at.slice(0, 10))}, {clock(c.at)}</span></li>
              ))}</ul>
            </section>
          )}
          <nav className="portal-days" aria-label="Day">{data.days.map((d, i) => {
            const count = d.visits.filter((v) => !v.notNeeded).length;
            return (
              <button key={d.day} type="button" className="button" aria-pressed={i === shown} onClick={() => setShown(i)}>
                {i === 0 ? 'Today' : dayLabel(d.day)}<span className="n muted"> {count}</span>
              </button>
            );
          })}</nav>
          <p className="muted small">
            {day.visits.length ? `${plural(day.visits.filter((v) => !v.notNeeded).length, 'visit')}, ${mins(day.load.work)} of work and ${mins(day.load.travel)} of driving, of your ${data.hours}h.` : 'Nothing planned for you this day.'}
          </p>
          <ol className="portal-visits">{day.visits.map((v) => <Visit key={v.id} v={v} today={day.day === data.today} onDialog={setDialog} act={act} />)}</ol>
        </main>
      )}
      {dialog && <Report {...dialog} onClose={() => setDialog(null)} act={act} />}
      <div className="toasts" role="status" aria-live="polite">{toast && <Toast toast={toast} />}</div>
    </div>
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
