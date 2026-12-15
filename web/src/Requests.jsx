import { ago, dueText, senderName, when, CHANNEL_LABEL, DUE_VERB, LEVEL_LABEL } from './format.js';
import { DATES, SHOW, WHO, filterLink, narrow } from './filters.js';
import { RequestsSkeleton } from './skeletons.jsx';
import { Avatar, Bubbles, Empty, Icon, Level, Status, Tile } from './ui.jsx';

// Waiting time and the catch-all category explain nothing, so they are left out.
export const whyText = (r) => (r.levelSource === 'safety_rule' ? r.reasons[0].text : r.levelReason)
  ?? (r.reasons.filter((x) => x.points && x.text !== 'General' && !x.text.startsWith('Waiting ')).map((x) => x.text).join('. ') || r.categoryLabel);

export function Requests({ filters, items, me, now, search, setSearch }) {
  if (!items) return <RequestsSkeleton />;

  const { show, who, priority, date, from, to } = filters;
  const narrowed = narrow(items, filters, search, me.id, now);
  const shown = narrowed.filter(SHOW[show].test);
  const go = (patch) => { location.hash = filterLink({ ...filters, ...patch }); };
  // Typing a date changes it several times, so those steps stay out of the Back button.
  const setDay = (patch) => location.replace(filterLink({ ...filters, ...patch }));

  return (
    <>
      <div><h1>Requests</h1><p className="lead">Every request, open and done. It starts with the ones assigned to you.</p></div>
      <section className="card flush" aria-labelledby="list-title">
        <div className="card-head">
          <h2 id="list-title">{show === 'open' ? 'Open requests' : SHOW[show].label}{who !== 'any' && `, ${WHO[who].toLowerCase()}`} <span className="n muted">{shown.length}</span></h2>
          <span className="muted small push">{show === 'done' ? 'Newest first' : 'Priority, then score, then oldest'}</span>
        </div>
        <div className="filters in-card" role="group" aria-label="Filter requests">
          <Bubbles current={show} options={Object.entries(SHOW).map(([key, s]) => ({ key, label: s.label, count: narrowed.filter(s.test).length, href: filterLink({ ...filters, show: key }) }))} />
          <FilterSelect label="Assignee" value={who} off="any" options={WHO} onChange={(v) => go({ who: v })} />
          <FilterSelect label="Priority" value={priority} off="any" options={{ any: 'Any priority', ...LEVEL_LABEL }} onChange={(v) => go({ priority: v })} />
          <FilterSelect label="Date received" value={date} off="any" options={DATES} onChange={(v) => go({ date: v })} />
          {date === 'custom' && <span className="dates">
            <label><span className="sr">From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setDay({ from: e.target.value })} /></label>
            <label>and <input type="date" value={to} min={from || undefined} onChange={(e) => setDay({ to: e.target.value })} /></label>
          </span>}
          {(filterLink(filters) !== filterLink() || search.trim()) && <a className="link" href={filterLink()} onClick={() => setSearch('')}>Reset filters</a>}
        </div>
        {shown.length ? <Table rows={shown} now={now} closed={show === 'done'} />
          : <Empty title="No matches">{who === 'any' ? 'No requests match these filters.' : <a className="link" href={filterLink({ ...filters, who: 'any' })}>Look in everyone's requests</a>}</Empty>}
      </section>
    </>
  );
}

const FilterSelect = ({ label, value, off, options, onChange }) => (
  <select className={`filter-select${value === off ? '' : ' on'}`} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select>
);

function Table({ rows, now, closed }) {
  return (
    <div className="table-wrap">
      <table className="requests">
        <thead><tr><th scope="col">Priority</th><th scope="col">Request</th><th scope="col">Property</th><th scope="col">From</th><th scope="col">{closed ? 'Done' : 'Due'}</th><th scope="col">Assignee</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Level level={r.level} /></td>
              <td>
                <a href={`#/request/${r.id}`} className="el strong" title={r.summary}>{r.summary}</a>
                <span className="el muted">
                  {r.duplicateOf ? <b className="tag warn">Possible duplicate of #{r.duplicateOf}</b> : r.reportCount > 1 ? <b className="tag">Reported {r.reportCount} times</b> : null}
                  {whyText(r)}
                </span>
              </td>
              <td><span className="with-tile"><Tile property={r.property} /><span><span className="el strong">{r.property?.ref ?? 'Not matched'}</span><span className="el muted">{r.property?.address ?? 'Link a property'}</span></span></span></td>
              <td><span className="el">{senderName(r)}</span><span className="muted channel" title={CHANNEL_LABEL[r.channel]}><Icon name={r.channel} size={13} />{ago(r.receivedAt, now)}</span></td>
              <td className="n">{closed ? when(r.closedAt, now) : <><span className={r.overdue ? 'late' : ''}>{dueText(r, now)}</span><span className="muted block">to {DUE_VERB[r.dueType]?.toLowerCase()}</span></>}</td>
              <td>{r.assignee ? <span className="person"><Avatar name={r.assignee.name} /><span className="el">{r.assignee.name.split(' ')[0]}</span></span> : <span className="muted">Unassigned</span>}</td>
              <td><Status request={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
