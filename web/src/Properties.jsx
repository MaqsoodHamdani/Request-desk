import { useEffect, useState } from 'react';
import { useData } from './api.js';
import { PROPERTY_SHOW, filterLink, narrowProperties, propertyLink, propertyRow } from './filters.js';
import { mayMove, plural } from './format.js';
import { readQuery } from './search.js';
import { Elsewhere, FoundIn, Marked, SearchBox } from './SearchBox.jsx';
import { RequestsSkeleton } from './skeletons.jsx';
import { Avatar, Bubbles, Dialog, Empty, Field, FilterSelect, NotLoaded, Tile } from './ui.jsx';

export function Properties({ filters, requests, me, staff, act }) {
  const { data, error } = useData('/properties');
  const [handing, setHanding] = useState(null); // whose work
  useEffect(() => setHanding(null), [filters.person]); // Back closes the dialog
  if (!data) return error ? <NotLoaded error={error} /> : <RequestsSkeleton what="properties" />;

  const { show, person, q } = filters;
  const narrowed = narrowProperties(data, filters);
  const shown = narrowed.filter(PROPERTY_SHOW[show].test);
  const who = staff.find((s) => String(s.id) === person);
  const all = q.trim() ? narrowProperties(data, { q }).length : 0;
  const links = all > shown.length ? [[propertyLink({ q }), places(all)]] : [];
  return (
    <>
      <div><h1>Properties</h1><p className="lead">Who looks after each property, and where too little is written down.</p></div>
      {who && <PersonStrip who={who} places={data} requests={requests} me={me} onHandOver={() => setHanding(who)} />}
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
      {handing && <HandOver from={handing} places={data} requests={requests} staff={staff} onClose={() => setHanding(null)} act={act} />}
    </>
  );
}

const openOf = (requests, who) => (requests ?? []).filter((r) => r.status !== 'closed' && r.assignee?.id === who.id).length;
const places = (n) => plural(n, 'property', 'properties');

/** Where one person stands, before a holiday or a last day. */
function PersonStrip({ who, places: all, requests, me, onHandOver }) {
  const main = all.filter((p) => p.main?.id === who.id).length, backup = all.filter((p) => p.backup?.id === who.id).length;
  const allowed = mayMove(me, who);
  return (
    <section className="card person-strip" aria-label={who.name}>
      <Avatar name={who.name} size={40} />
      <div><h2>{who.name}</h2><span className="muted">Main person for {main}, backup for {backup}. <a className="link" href={filterLink({ who: String(who.id) })}>{plural(openOf(requests, who), 'open request')}</a></span></div>
      <div className="push hand">
        <button type="button" className="button" disabled={!allowed} aria-describedby={allowed ? undefined : 'hand-why'} onClick={onHandOver}>Hand over</button>
        {!allowed && <span id="hand-why" className="muted small">Only {who.name} or a team lead can do this</span>}
      </div>
    </section>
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
    <Dialog title={`Hand over ${from.name}'s work`} subtitle="Every move is written to the logs." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy || !(what.requests || what.properties)}>Hand over</button></>}>
      <Field label="To"><select value={toId} onChange={(e) => setToId(Number(e.target.value))}>{others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <fieldset className="stack tight">
        <legend className="field-label">What moves?</legend>
        {tick('requests', plural(openOf(requests, from), 'open request'), 'Enough for a holiday or sick leave.')}
        {tick('properties', places(mine), `For good. ${to.name} becomes main person or backup.`)}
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
