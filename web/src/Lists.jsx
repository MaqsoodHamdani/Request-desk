import { useRef, useState } from 'react';
import { useData } from './api.js';
import { channelWord, contact, duration, when } from './format.js';
import { ALERTS, KIND, alertLink, alertRow, messageRow, narrowAlerts, narrowOutbox, outboxLink } from './filters.js';
import { readQuery } from './search.js';
import { FoundIn, Marked, SearchBox } from './SearchBox.jsx';
import { ListSkeleton, RowsSkeleton } from './skeletons.jsx';
import { Bubbles, Empty, Icon, Level, NotLoaded, Status, Tile } from './ui.jsx';

/** Clears the alerts that are on the screen, not one that came in a moment ago. */
function clearAlerts(list, act) {
  const n = `${list.length} ${list.length === 1 ? 'alert' : 'alerts'}`;
  act('POST', '/alerts/clear', { ids: list.map((a) => a.id) }, `${n} cleared`);
}

/** "Not started, 2 h past the limit", or for an answer AI gave: "Answered by AI, 10:15". */
const alertWhen = (a, now) => (a.type === 'ai_answered' ? `${a.label}, ${when(a.createdAt, now)}` : `${a.label}, ${duration(new Date(now) - new Date(a.dueAt))} past the limit`);

const Dismiss = ({ alert, act }) => (
  <button type="button" className="button dismiss" aria-label={`Dismiss alert #${alert.request.id}, ${alert.label}`} onClick={() => act('POST', '/alerts/clear', { ids: [alert.id] }, 'Alert dismissed')}>Dismiss</button>
);

export function Alerts({ now, filters, requests, act }) {
  const { data, error } = useData('/alerts');
  if (!data) return error ? <NotLoaded error={error} /> : <ListSkeleton what="alerts" bubbles={6} />;
  const { type, q } = filters;
  const ofType = (list, t) => (t === 'all' ? list : list.filter((a) => a.type === t));
  const found = narrowAlerts(data.open, requests, q);
  const open = ofType(found, type), cleared = ofType(narrowAlerts(data.cleared, requests, q), type);
  const query = readQuery(q), mark = (text) => <Marked text={text} query={query} />;
  const why = (a) => <FoundIn row={alertRow(a, requests?.find((r) => r.id === a.request.id))} query={query} />;
  return (
    <>
      <div><h1>Alerts</h1><p className="lead">Requests that passed a time limit, and answers that AI gave from the rules. A late alert clears itself when the request moves on. You can clear any alert here.</p></div>
      <div className="filters" role="group" aria-label="Filter alerts">
        <Bubbles current={type} options={Object.entries(ALERTS).map(([key, label]) => ({ key, label, count: ofType(found, key).length, href: alertLink({ type: key, q }) }))} />
        <div className="filter-end"><SearchBox label="Search alerts" placeholder="Name, phone, address or #12" hint="Tenant, phone number, address, vendor, assignee or request number" value={q} count={open.length + cleared.length} onChange={(v) => location.replace(alertLink({ type, q: v }))} /></div>
      </div>
      <section className="card flush">
        <div className="card-head"><h2>Open alerts <span className="n muted">{open.length}</span></h2>
          {open.length > 0 && <button type="button" className="button push" onClick={() => clearAlerts(open, act)}><Icon name="check" size={15} />{open.length === data.open.length ? 'Clear all' : `Clear these ${open.length}`}</button>}</div>
        {open.length ? (
          <ul className="rows">{open.map((a) => (
            <li key={a.id}>
              <span className="row-icon late"><Icon name={a.type === 'ai_answered' ? 'check' : 'bell'} size={18} /></span>
              <span className="row-main"><a className="strong" href={`#/request/${a.request.id}`}>#{a.request.id} {mark(a.request.summary)}</a><span className="muted small">{a.type === 'ai_answered' ? alertWhen(a, now) : <>{mark(a.label)}, {duration(new Date(now) - new Date(a.dueAt))} past the limit</>}. {a.request.assignee ? <>Assigned to {mark(a.request.assignee.name)}.</> : 'Nobody is assigned.'} {why(a)}</span></span>
              <span className="row-side"><Level level={a.request.level} /><Status request={a.request} /><span className="row-ref"><Tile property={a.request.property} />{a.request.property ? mark(a.request.property.ref) : 'No property'}</span><Dismiss alert={a} act={act} /></span>
            </li>
          ))}</ul>
        ) : found.length ? <Empty title="No matches">No open alerts of this kind{q.trim() && ' match'}. <a className="link" href={alertLink({ q })}>Look in all alerts</a></Empty>
          : data.open.length ? <Empty title="No matches">No open alert matches this search.</Empty> : <Empty title="Nothing is late">New alerts appear here as soon as a limit passes.</Empty>}
      </section>
      {cleared.length > 0 && (
        <section className="card flush">
          <div className="card-head"><h2>Cleared</h2><span className="muted small">Latest 20</span></div>
          <ul className="rows">{cleared.map((a) => (
            <li key={a.id}><span className="row-icon"><Icon name="check" size={18} /></span><span className="row-main"><a className="strong" href={`#/request/${a.request.id}`}>#{a.request.id} {mark(a.request.summary)}</a><span className="muted small">{mark(a.label)}, cleared {a.clearedBy && `by ${a.clearedBy}, `}{when(a.clearedAt, now)}. {why(a)}</span></span></li>
          ))}</ul>
        </section>
      )}
    </>
  );
}

/** The bell in the header. The browser's own popover closes it on Escape or a click outside. */
export function AlertsBell({ count, now, act }) {
  const bell = useRef(null), panel = useRef(null);
  const [open, setOpen] = useState(false);
  const { data } = useData(open ? '/alerts' : null);
  const recent = data && [...data.open].sort((a, b) => b.dueAt.localeCompare(a.dueAt)).slice(0, 10);
  const close = () => panel.current.hidePopover();
  const place = (e) => {
    if (e.newState !== 'open') return;
    const r = bell.current.getBoundingClientRect();
    panel.current.style.top = `${r.bottom + 8}px`;
    const screen = document.documentElement.clientWidth; // the panel is 460px wide and never leaves the screen
    panel.current.style.right = `${Math.max(16, Math.min(screen - r.right, screen - 476))}px`;
  };
  return (
    <>
      <button ref={bell} type="button" className="bell" popoverTarget="bell-panel" aria-label={count ? `Alerts, ${count} open` : 'Alerts'}>
        <Icon name="bell" size={18} />{count > 0 && <span className="n" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
      </button>
      <div ref={panel} id="bell-panel" popover="auto" className="bell-panel" role="dialog" aria-label="Recent alerts" onBeforeToggle={place} onToggle={(e) => setOpen(e.newState === 'open')}>
        <h2>Recent alerts</h2>
        {!recent ? <RowsSkeleton rows={4} what="alerts" /> : recent.length ? (
          <ul>{recent.map((a) => (
            <li key={a.id}><a href={`#/request/${a.request.id}`} onClick={close}>
              <span><span className="el strong">#{a.request.id} {a.request.summary}</span><span className="el muted small">{alertWhen(a, now)}</span></span>
              <Level level={a.request.level} />
            </a><Dismiss alert={a} act={act} /></li>
          ))}</ul>
        ) : <Empty title="Nothing is late">New alerts appear here.</Empty>}
        <div className="bell-foot">{recent?.length > 0 && <button type="button" className="button" onClick={() => clearAlerts(data.open, act)}>Clear all</button>}<a className="button" href="#/alerts" onClick={close}>View all alerts</a></div>
      </div>
    </>
  );
}

const SENT = { pending: 'Sending', simulated: 'Simulated', sent: 'Sent', failed: 'Failed' };

export function Outbox({ now, status, q }) {
  const { data, error } = useData('/outbox');
  if (!data) return error ? <NotLoaded error={error} /> : <ListSkeleton what="messages" />;
  const live = status.mail === 'smtp';
  const shown = narrowOutbox(data, q);
  const query = readQuery(q), mark = (text) => <Marked text={text} query={query} />;
  return (
    <>
      <div><h1>Outbox</h1><p className="lead">{live
        ? `Alerts and “done” emails are really sent to ${status.reviewerEmail}. Replies to tenants are simulated.`
        : 'Every message the app would send. Simulated means nothing left this computer.'}</p></div>
      <section className="card flush">
        <div className="card-head"><h2>Messages <span className="n muted">{shown.length}</span></h2><span className="muted small">Newest first</span>
          <span className="filter-end"><SearchBox label="Search messages" placeholder="Recipient, words or #12" hint="Recipient, subject, words from the message or request number" value={q} count={shown.length} onChange={(v) => location.replace(outboxLink({ q: v }))} /></span>
        </div>
        {shown.length ? (
          <ul className="rows">{shown.map((m) => (
            <li key={m.id}>
              <span className={`row-icon${m.kind === 'alert' ? ' late' : ''}`}><Icon name={KIND[m.kind][0]} size={18} /></span>
              <details className="row-main">
                <summary><span className="strong">{mark(m.subject ?? KIND[m.kind][1])}</span><span className="muted small">{mark(KIND[m.kind][1])} by {mark(channelWord(m.channel))} to {mark(contact(m.recipient))}, {when(m.createdAt, now)}. <FoundIn row={messageRow(m)} query={query} /></span></summary>
                <pre>{mark(m.body)}</pre>
                {m.error && <p className="problem">Could not send: {m.error}</p>}
                {m.requestId && <a className="link" href={`#/request/${m.requestId}`}>Open request #{m.requestId}</a>}
              </details>
              <span className="row-side"><span className={`tag mail-${m.status}`}>{SENT[m.status]}</span></span>
            </li>
          ))}</ul>
        ) : data.length ? <Empty title="No matches">No message matches this search.</Empty> : <Empty title="Nothing sent yet">Mark a request as done, or skip ahead a day to trigger alerts.</Empty>}
      </section>
    </>
  );
}
