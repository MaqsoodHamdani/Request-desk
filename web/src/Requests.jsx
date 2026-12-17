import { ago, dueText, senderName, when, CHANNEL_LABEL, DUE_VERB, LEVEL_LABEL } from './format.js';
import { DATES, SHOW, WHO, filterLink, narrow, readFilters, requestRow } from './filters.js';
import { readQuery } from './search.js';
import { Elsewhere, FoundIn, Marked, SearchBox } from './SearchBox.jsx';
import { RequestsSkeleton } from './skeletons.jsx';
import { Avatar, Bubbles, Empty, FilterSelect, Icon, Level, NeedsCheck, Status, Tile } from './ui.jsx';

// Waiting time and the catch-all category explain nothing, so they are left out.
export const whyText = (r) => (r.levelSource === 'safety_rule' ? r.reasons[0].text : r.levelReason)
  ?? (r.reasons.filter((x) => x.points && x.text !== 'General' && !x.text.startsWith('Waiting ')).map((x) => x.text).join('. ') || r.categoryLabel);

export function Requests({ filters, items, me, staff, now }) {
  if (!items) return <RequestsSkeleton />;

  const { show, who, priority, date, from, to, q } = filters;
  const narrowed = narrow(items, filters, me.id, now);
  const shown = narrowed.filter(SHOW[show].test);
  const whoText = WHO[who]?.toLowerCase() ?? staff.find((s) => String(s.id) === who)?.name ?? 'unknown person';
  // An employee sees only their own, unassigned ones and those of a colleague they cover, so not "Anyone".
  const lead = me.role === 'lead';
  const all = lead ? "everyone's requests" : 'yours and unassigned';
  const go = (patch) => { location.hash = filterLink({ ...filters, ...patch }); };
  // Typing changes these several times, so those steps stay out of the Back button.
  const retype = (patch) => location.replace(filterLink({ ...filters, ...patch }));
  // The same search without the other filters. The caller's request may be a colleague's, or already done.
  const found = q.trim() ? narrow(items, { ...readFilters(`who=any`), q }, me.id, now) : [];
  const links = found.length === shown.length ? [] : ['open', 'done']
    .map((key) => [filterLink({ q, who: 'any', show: key }), found.filter(SHOW[key].test).length, key])
    .filter(([href, n]) => n && href !== filterLink(filters)).map(([href, n, key]) => [href, `${n} ${key}`]);

  return (
    <>
      <div><h1>Requests</h1><p className="lead">Every request, open and done. It starts with the ones assigned to you.</p></div>
      <section className="card flush" aria-labelledby="list-title">
        <div className="card-head">
          <h2 id="list-title">{show === 'open' ? 'Open requests' : SHOW[show].label}{who !== 'any' && `, ${whoText}`} <span className="n muted">{shown.length}</span></h2>
          {filterLink(filters) !== filterLink() && <a className="link" href={filterLink()}>Reset filters</a>}
          <span className="muted small push">{show === 'done' ? 'Newest first' : 'Priority, then score, then oldest'}</span>
        </div>
        <div className="filters in-card" role="group" aria-label="Filter requests">
          <Bubbles current={show} options={Object.entries(SHOW).map(([key, s]) => ({ key, label: s.label, count: narrowed.filter(s.test).length, href: filterLink({ ...filters, show: key }) }))} />
          <div className="filter-end">
            <FilterSelect label="Assignee" value={who} off="any" options={[...Object.entries(lead ? WHO : { ...WHO, any: 'All' }), ...(lead ? staff : me.covers).map((s) => [String(s.id), s.name])]} onChange={(v) => go({ who: v })} />
            <FilterSelect label="Priority" value={priority} off="any" options={{ any: 'Any priority', ...LEVEL_LABEL, check: 'Needs a check' }} onChange={(v) => go({ priority: v })} />
            <FilterSelect label="Date received" value={date} off="any" options={DATES} onChange={(v) => go({ date: v })} />
            {date === 'custom' && <span className="dates">
              <label><span className="sr">From</span><input type="date" value={from} max={to || undefined} onChange={(e) => retype({ from: e.target.value })} /></label>
              <label>and <input type="date" value={to} min={from || undefined} onChange={(e) => retype({ to: e.target.value })} /></label>
            </span>}
            <SearchBox label="Search requests" placeholder="Name, phone, address or #12" hint="Tenant, phone number, address, vendor, request number or words from the message" value={q} count={shown.length} onChange={(v) => retype({ q: v })} />
          </div>
        </div>
        <Elsewhere where={`In ${all}, any date`} links={links} />
        {shown.length ? <Table rows={shown} now={now} closed={show === 'done'} query={readQuery(q)} />
          : q.trim() ? <Empty title={links.length ? 'No matches with these filters' : 'No matches'}>{links.length ? 'Follow a link above to see the matches outside them.' : 'Try fewer words, a phone number, an address or a request number such as #12.'}</Empty>
          : <Empty title="No matches">{who === 'any' ? 'No requests match these filters.' : <a className="link" href={filterLink({ ...filters, who: 'any' })}>Look in {all}</a>}</Empty>}
      </section>
    </>
  );
}

function Table({ rows, now, closed, query }) {
  const mark = (text) => <Marked text={text} query={query} />;
  return (
    <div className="table-wrap">
      <table className="requests">
        <thead><tr><th scope="col">Priority</th><th scope="col">Request</th><th scope="col">Property</th><th scope="col">From</th><th scope="col">{closed ? 'Done' : 'Due'}</th><th scope="col">Assignee</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Level level={r.level} /><NeedsCheck r={r} /></td>
              <td>
                <a href={`#/request/${r.id}`} className="el strong" title={r.summary}>{mark(r.summary)}</a>
                <span className="el muted">
                  {r.duplicateOf ? <b className="tag warn">Possible duplicate of #{r.duplicateOf}</b> : r.reportCount > 1 ? <b className="tag">Reported {r.reportCount} times</b> : null}
                  {r.waitingDecision && <b className="tag warn">Waiting for a decision</b>}
                  <span className="n">{query.number || query.words.includes(String(r.id)) ? <mark>#{r.id}</mark> : `#${r.id}`}</span> <FoundIn row={requestRow(r)} query={query}>{whyText(r)}</FoundIn>
                </span>
              </td>
              <td><span className="with-tile"><Tile property={r.property} /><span><span className="el strong">{r.property ? mark(r.property.ref) : 'Not matched'}</span><span className="el muted">{r.property ? mark(r.property.address) : 'Link a property'}</span></span></span></td>
              <td><span className="el">{mark(senderName(r))}</span><span className="muted channel" title={CHANNEL_LABEL[r.channel]}><Icon name={r.channel} size={13} />{ago(r.receivedAt, now)}</span></td>
              <td className="n">{closed ? when(r.closedAt, now) : <><span className={r.overdue ? 'late' : ''}>{dueText(r, now)}</span><span className="muted block">to {DUE_VERB[r.dueType]?.toLowerCase()}</span></>}</td>
              <td>{r.assignee ? <><span className="person"><Avatar name={r.assignee.name} /><span className="el">{mark(r.assignee.name.split(' ')[0])}</span></span>{r.assignee.coveredBy && <span className="el muted small">{r.assignee.coveredBy.name.split(' ')[0]} covers</span>}</> : <span className="muted">Unassigned</span>}</td>
              <td><Status request={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
