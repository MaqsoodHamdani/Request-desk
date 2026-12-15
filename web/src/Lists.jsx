import { useRef, useState } from 'react';
import { useData } from './api.js';
import { channelWord, contact, duration, when } from './format.js';
import { ListSkeleton, RowsSkeleton } from './skeletons.jsx';
import { Bubbles, Empty, Icon, Level, Status, Tile } from './ui.jsx';

const ALERTS = { all: 'All', not_started: 'Not started', on_hold: 'On hold too long', not_finished: 'Not finished' };

export function Alerts({ now, query }) {
  const { data } = useData('/alerts');
  if (!data) return <ListSkeleton what="alerts" bubbles={4} />;
  const asked = new URLSearchParams(query).get('type');
  const type = Object.hasOwn(ALERTS, asked) ? asked : 'all';
  const ofType = (list, t) => (t === 'all' ? list : list.filter((a) => a.type === t));
  const open = ofType(data.open, type), cleared = ofType(data.cleared, type);
  return (
    <>
      <div><h1>Alerts</h1><p className="lead">Requests that passed a time limit. An alert clears itself when the request moves on.</p></div>
      <div className="filters" role="group" aria-label="Filter alerts">
        <Bubbles current={type} options={Object.entries(ALERTS).map(([key, label]) => ({ key, label, count: ofType(data.open, key).length, href: key === 'all' ? '#/alerts' : `#/alerts?type=${key}` }))} />
      </div>
      <section className="card flush">
        <div className="card-head"><h2>Open alerts <span className="n muted">{open.length}</span></h2></div>
        {open.length ? (
          <ul className="rows">{open.map((a) => (
            <li key={a.id}>
              <span className="row-icon late"><Icon name="bell" size={18} /></span>
              <span className="row-main"><a className="strong" href={`#/request/${a.request.id}`}>#{a.request.id} {a.request.summary}</a><span className="muted small">{a.label}, {duration(new Date(now) - new Date(a.dueAt))} past the limit. {a.request.assignee ? `Assigned to ${a.request.assignee.name}.` : 'Nobody is assigned.'}</span></span>
              <span className="row-side"><Level level={a.request.level} /><Status request={a.request} /><span className="row-ref"><Tile property={a.request.property} />{a.request.property?.ref ?? 'No property'}</span></span>
            </li>
          ))}</ul>
        ) : data.open.length ? <Empty title="No matches">No open alerts of this kind.</Empty> : <Empty title="Nothing is late">New alerts appear here as soon as a limit passes.</Empty>}
      </section>
      {cleared.length > 0 && (
        <section className="card flush">
          <div className="card-head"><h2>Cleared</h2><span className="muted small">Latest 20</span></div>
          <ul className="rows">{cleared.map((a) => (
            <li key={a.id}><span className="row-icon"><Icon name="check" size={18} /></span><span className="row-main"><a className="strong" href={`#/request/${a.request.id}`}>#{a.request.id} {a.request.summary}</a><span className="muted small">{a.label}, cleared {when(a.clearedAt, now)}</span></span></li>
          ))}</ul>
        </section>
      )}
    </>
  );
}

/** The bell in the header. The browser's own popover closes it on Escape or a click outside. */
export function AlertsBell({ count, now }) {
  const bell = useRef(null), panel = useRef(null);
  const [open, setOpen] = useState(false);
  const { data } = useData(open ? '/alerts' : null);
  const recent = data && [...data.open].sort((a, b) => b.dueAt.localeCompare(a.dueAt)).slice(0, 10);
  const close = () => panel.current.hidePopover();
  const place = (e) => {
    if (e.newState !== 'open') return;
    const r = bell.current.getBoundingClientRect();
    panel.current.style.top = `${r.bottom + 8}px`;
    panel.current.style.right = `${Math.max(16, document.documentElement.clientWidth - r.right)}px`;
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
              <span><span className="el strong">#{a.request.id} {a.request.summary}</span><span className="el muted small">{a.label}, {duration(new Date(now) - new Date(a.dueAt))} past the limit</span></span>
              <Level level={a.request.level} />
            </a></li>
          ))}</ul>
        ) : <Empty title="Nothing is late">New alerts appear here.</Empty>}
        <div className="bell-foot"><a className="button" href="#/alerts" onClick={close}>View all alerts</a></div>
      </div>
    </>
  );
}

const KIND = { alert: ['bell', 'Late alert'], done: ['check', 'Request done'], reply: ['send', 'Reply to tenant'] };
const SENT = { pending: 'Sending', simulated: 'Simulated', sent: 'Sent', failed: 'Failed' };

export function Outbox({ now, status }) {
  const { data } = useData('/outbox');
  if (!data) return <ListSkeleton what="messages" />;
  const live = status.mail === 'smtp';
  return (
    <>
      <div><h1>Outbox</h1><p className="lead">{live
        ? `Alerts and “done” emails are really sent to ${status.reviewerEmail}. Replies to tenants are simulated.`
        : 'Every message the app would send. Simulated means nothing left this computer.'}</p></div>
      <section className="card flush">
        <div className="card-head"><h2>Messages <span className="n muted">{data.length}</span></h2><span className="muted small">Newest first</span></div>
        {data.length ? (
          <ul className="rows">{data.map((m) => (
            <li key={m.id}>
              <span className={`row-icon${m.kind === 'alert' ? ' late' : ''}`}><Icon name={KIND[m.kind][0]} size={18} /></span>
              <details className="row-main">
                <summary><span className="strong">{m.subject ?? KIND[m.kind][1]}</span><span className="muted small">{KIND[m.kind][1]} by {channelWord(m.channel)} to {contact(m.recipient)}, {when(m.createdAt, now)}</span></summary>
                <pre>{m.body}</pre>
                {m.error && <p className="problem">Could not send: {m.error}</p>}
                {m.requestId && <a className="link" href={`#/request/${m.requestId}`}>Open request #{m.requestId}</a>}
              </details>
              <span className="row-side"><span className={`tag mail-${m.status}`}>{SENT[m.status]}</span></span>
            </li>
          ))}</ul>
        ) : <Empty title="Nothing sent yet">Mark a request as done, or skip ahead a day to trigger alerts.</Empty>}
      </section>
    </>
  );
}
