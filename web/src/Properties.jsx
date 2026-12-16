import { useEffect, useState } from 'react';
import { useData } from './api.js';
import { PROPERTY_SHOW, dayOf, filterLink, narrowProperties, propertyLink, propertyRow } from './filters.js';
import { awayText, mayMove, plural } from './format.js';
import { readQuery } from './search.js';
import { Elsewhere, FoundIn, Marked, SearchBox } from './SearchBox.jsx';
import { RequestsSkeleton } from './skeletons.jsx';
import { Avatar, Bubbles, Dialog, Empty, Field, FilterSelect, NotLoaded, Tile } from './ui.jsx';

export function Properties({ filters, requests, me, staff, now, act }) {
  const { data, error } = useData('/properties');
  const [dialog, setDialog] = useState(null); // 'hand' or 'away', for the person in the filter
  useEffect(() => setDialog(null), [filters.person]); // Back closes the dialog
  if (!data) return error ? <NotLoaded error={error} /> : <RequestsSkeleton what="properties" />;

  const { show, person, q } = filters;
  const narrowed = narrowProperties(data, filters);
  const shown = narrowed.filter(PROPERTY_SHOW[show].test);
  const who = staff.find((s) => String(s.id) === person);
  const all = q.trim() ? narrowProperties(data, { q }).length : 0;
  const links = all > shown.length ? [[propertyLink({ q }), places(all)]] : [];
  return (
    <>
      <div><h1>Properties</h1><p className="lead">Who looks after each property, and where too little is written down.{staff.filter((s) => s.away && s !== who).map((s) => <span className="block" key={s.id}><a className="link" href={propertyLink({ person: String(s.id) })}>{s.name}</a>: {awayText(s.away)}</span>)}</p></div>
      {who && <PersonStrip who={who} places={data} requests={requests} me={me} onOpen={setDialog} act={act} />}
      <section className="card flush" aria-labelledby="list-title">
        <div className="card-head"><h2 id="list-title">{show === 'all' ? 'All properties' : PROPERTY_SHOW[show].label}{who && `, ${who.name}`} <span className="n muted">{shown.length}</span></h2>{propertyLink(filters) !== propertyLink() && <a className="link" href={propertyLink()}>Reset filters</a>}</div>
        <div className="filters in-card" role="group" aria-label="Filter properties">
          <Bubbles current={show} options={Object.entries(PROPERTY_SHOW).map(([key, s]) => ({ key, label: s.label, count: narrowed.filter(s.test).length, href: propertyLink({ ...filters, show: key }) }))} />
          <div className="filter-end">
            <FilterSelect label="Main person or backup" value={person} off="any" options={[['any', 'Anyone'], ...staff.map((s) => [String(s.id), s.name])]} onChange={(v) => { location.hash = propertyLink({ ...filters, person: v }); }} />
            <SearchBox label="Search properties" placeholder="Address, tenant, phone or note" hint="Address, reference, tenant, phone number, vendor or anything noted, such as boiler" value={q} count={shown.length} onChange={(v) => location.replace(propertyLink({ ...filters, q: v }))} />
          </div>
        </div>
        <Elsewhere where="In all properties" links={links} />
        {shown.length ? <Table rows={shown} query={readQuery(q)} />
          : q.trim() ? <Empty title={links.length ? 'No matches with these filters' : 'No matches'}>{links.length ? 'Follow a link above to see the matches outside them.' : 'Try fewer words, part of the address, a tenant or a phone number.'}</Empty>
          : <Empty title="No matches">No properties match these filters.</Empty>}
      </section>
      {who && dialog === 'hand' && <HandOver from={who} places={data} requests={requests} staff={staff} onClose={() => setDialog(null)} act={act} />}
      {who && dialog === 'away' && <Away who={who} places={data} staff={staff} now={now} onClose={() => setDialog(null)} act={act} />}
    </>
  );
}

const openOf = (requests, who) => (requests ?? []).filter((r) => r.status !== 'closed' && r.assignee?.id === who.id).length;
const places = (n) => plural(n, 'property', 'properties');

/** Where one person stands, before a holiday or a last day. */
function PersonStrip({ who, places: all, requests, me, onOpen, act }) {
  const main = all.filter((p) => p.main?.id === who.id).length, backup = all.filter((p) => p.backup?.id === who.id).length;
  const allowed = mayMove(me, who);
  return (
    <section className="card person-strip" aria-label={who.name}>
      <Avatar name={who.name} size={40} />
      <div><h2>{who.name}</h2><span className="muted">Main person for {main}, backup for {backup}. <a className="link" href={filterLink({ who: String(who.id) })}>{plural(openOf(requests, who), 'open request')}</a></span>{who.away && <span className="block">{awayText(who.away)}</span>}</div>
      <div className="push hand">
        <span className="actions">
          <button type="button" className="button" disabled={!allowed} aria-describedby={allowed ? undefined : 'hand-why'} onClick={() => onOpen('hand')}>Hand over</button>
          <button type="button" className="button" disabled={!allowed} aria-describedby={allowed ? undefined : 'hand-why'} onClick={() => onOpen('away')}>{who.away ? 'Change dates' : 'Mark as away'}</button>
          {who.away && <button type="button" className="button primary" disabled={!allowed} onClick={() => act('DELETE', `/staff/${who.id}/away`, undefined, `${who.name} is back`)}>Back now</button>}
        </span>
        {!allowed && <span id="hand-why" className="muted small">Only {who.name} or a team lead can do this</span>}
      </div>
    </section>
  );
}

/** For a holiday or sick leave: a colleague covers, and nothing has to be moved back. */
function Away({ who, places: all, staff, now, onClose, act }) {
  const free = staff.filter((s) => s.id !== who.id && !s.away);
  const shared = (s) => all.filter((p) => p.main?.id === who.id && p.backup?.id === s.id).length;
  const [coverId, setCoverId] = useState(() => free.find((s) => s.id === who.away?.cover.id)?.id ?? [...free].sort((a, b) => shared(b) - shared(a))[0]?.id);
  const days = (from, n) => { const d = new Date(from); d.setDate(d.getDate() + n); return dayOf(d); };
  const [backOn, setBackOn] = useState(who.away ? days(who.away.backAt, 0) : days(now, 7));
  const [busy, setBusy] = useState(false);
  const cover = free.find((s) => s.id === coverId);
  async function save() {
    setBusy(true);
    if (await act('POST', `/staff/${who.id}/away`, { coverId, backAt: new Date(`${backOn}T00:00`).toISOString() }, `${cover.name} covers for ${who.name}`)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title={who.away ? `${who.name} is away` : `Mark ${who.name} as away`} subtitle="For a holiday or sick leave." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy || !cover || !backOn}>Save</button></>}>
      {cover ? <>
        <Field label="First day back"><input type="date" required min={days(now, 1)} value={backOn} onChange={(e) => setBackOn(e.target.value)} /></Field>
        <Field label="Who covers?"><select value={coverId} onChange={(e) => setCoverId(Number(e.target.value))}>{free.map((s) => <option key={s.id} value={s.id}>{s.name}{shared(s) ? `, backup for ${places(shared(s))}` : ''}</option>)}</select></Field>
        <p className="muted small none">{cover.name} sees {who.name}'s open requests and new ones, and can answer the decisions waiting for {who.name}. On the first day back, everything is {who.name}'s again by itself.</p>
      </> : <p>Everyone else is away too, so nobody can cover.</p>}
    </Dialog>
  );
}

function HandOver({ from, places: all, requests, staff, onClose, act }) {
  const others = staff.filter((s) => s.id !== from.id);
  const [toId, setToId] = useState(others[0].id);
  const [what, setWhat] = useState({ requests: true, properties: false });
  const [busy, setBusy] = useState(false);
  const to = others.find((s) => s.id === toId);
  const mine = all.filter((p) => [p.main?.id, p.backup?.id].includes(from.id)).length;
  const said = (r) => {
    const moved = [what.requests && plural(r.requests, 'open request'), what.properties && places(r.properties)].filter(Boolean).join(' and ');
    return `Moved ${moved} to ${to.name}.${r.noBackup ? ` ${places(r.noBackup)} now ${r.noBackup === 1 ? 'has' : 'have'} no backup.` : ''}`;
  };
  async function save() {
    setBusy(true);
    if (await act('POST', '/handover', { fromId: from.id, toId, ...what }, said)) onClose();
    else setBusy(false);
  }
  const tick = (name, title, note) => (
    <label className="choice"><input type="checkbox" checked={what[name]} onChange={(e) => setWhat({ ...what, [name]: e.target.checked })} /><span><span className="strong block">{title}</span><span className="muted small">{note}</span></span></label>
  );
  return (
    <Dialog title={`Hand over ${from.name}'s work`} subtitle="This is for good. For a holiday or sick leave, use Mark as away." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy || !(what.requests || what.properties)}>Hand over</button></>}>
      <Field label="To"><select value={toId} onChange={(e) => setToId(Number(e.target.value))}>{others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <fieldset className="stack tight">
        <legend className="field-label">What moves?</legend>
        {tick('requests', plural(openOf(requests, from), 'open request'), `${to.name} finishes them.`)}
        {tick('properties', places(mine), `${to.name} becomes main person or backup.`)}
      </fieldset>
    </Dialog>
  );
}

const Who = ({ person, mark }) => (person ? <span className="person"><Avatar name={person.name} /><span className="el">{mark(person.name.split(' ')[0])}</span></span> : <span className="tag warn">None</span>);

function Table({ rows, query }) {
  const mark = (text) => <Marked text={text} query={query} />;
  return (
    <div className="table-wrap">
      <table className="requests places">
        <thead><tr><th scope="col">Property</th><th scope="col">Tenants</th><th scope="col">Main person</th><th scope="col">Backup</th><th scope="col">Vendors</th><th scope="col">Open requests</th><th scope="col">What we know</th></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.id}>
            <td><span className="with-tile"><Tile property={p} /><span><a className="el strong" href={`#/property/${p.id}`}>{mark(p.ref)}</a><span className="el muted" title={p.address}>{mark(`${p.address}, ${p.city}`)}</span></span></span></td>
            <td>{p.tenants.map((t) => <span className="el" key={t.id}>{mark(t.fullName)}</span>)}</td>
            <td><Who person={p.main} mark={mark} /></td>
            <td><Who person={p.backup} mark={mark} /></td>
            <td>{p.vendors.length ? p.vendors.map((v) => <span className="el" key={v.id}>{mark(v.name)}</span>) : <span className="muted">None yet</span>}</td>
            <td className="n">{p.openRequests || <span className="muted">0</span>}</td>
            <td>
              <span className="el">{p.nothingRecorded ? <b className="tag warn">Nothing recorded</b> : p.knownBy ? <b className="tag warn">Known only by {p.knownBy.name.split(' ')[0]}</b> : 'Known by several people'}</span>
              <FoundIn row={propertyRow(p)} query={query}>
                {p.missing.length > 0 && <span className="el muted" title={`Missing: ${p.missing.join(', ')}`}>Missing: {p.missing.join(', ').toLowerCase()}</span>}
              </FoundIn>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
