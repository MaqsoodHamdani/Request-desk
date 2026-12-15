import { useContext, useState } from 'react';
import { Refresh, api, useData } from './api.js';
import { narrowVendors, vendorLink, vendorRow } from './filters.js';
import { readQuery } from './search.js';
import { Elsewhere, FoundIn, Marked, SearchBox } from './SearchBox.jsx';
import { contact, date, plural } from './format.js';
import { AddNote, NoteList } from './notes.jsx';
import { RequestSkeleton, RequestsSkeleton } from './skeletons.jsx';
import { Dialog, Empty, Field, FilterSelect, Icon, NotLoaded, Problem, Tile } from './ui.jsx';

export function Vendors({ filters }) {
  const { data, error } = useData('/vendors');
  const [adding, setAdding] = useState(false);
  if (!data) return error ? <NotLoaded error={error} /> : <RequestsSkeleton what="vendors" />;
  const trades = [...new Map(data.map((v) => [v.trade, v.tradeLabel]))].sort((a, b) => a[1].localeCompare(b[1]));
  const { q } = filters, trade = trades.some(([key]) => key === filters.trade) ? filters.trade : 'any';
  const shown = narrowVendors(data, { trade, q });
  const all = q.trim() ? narrowVendors(data, { q }).length : 0;
  const links = all > shown.length ? [[vendorLink({ q }), plural(all, 'vendor')]] : [];
  const query = readQuery(q), mark = (text) => <Marked text={text} query={query} />;
  return (
    <>
      <div className="page-head">
        <div><h1>Vendors</h1><p className="lead">The companies you call, what they do, and what it is like to work with them.</p></div>
        <button type="button" className="button" onClick={() => setAdding(true)}><Icon name="plus" size={15} />Add vendor</button>
      </div>
      <section className="card flush" aria-labelledby="list-title">
        <div className="card-head">
          <h2 id="list-title">All vendors <span className="n muted">{shown.length}</span></h2>
          {vendorLink({ trade, q }) !== vendorLink() && <a className="link" href={vendorLink()}>Reset filters</a>}
          <span className="filter-end" role="group" aria-label="Filter vendors">
            <FilterSelect label="Trade" value={trade} off="any" options={[['any', 'Any trade'], ...trades]} onChange={(v) => { location.hash = vendorLink({ trade: v, q }); }} />
            <SearchBox label="Search vendors" placeholder="Name, trade, city or phone" value={q} count={shown.length} onChange={(v) => location.replace(vendorLink({ trade, q: v }))} />
          </span>
        </div>
        <Elsewhere where="In all trades" links={links} />
        {shown.length ? (
          <div className="table-wrap">
            <table className="requests vendors">
              <thead><tr><th scope="col">Vendor</th><th scope="col">Trade</th><th scope="col">Cities</th><th scope="col">Phone</th><th scope="col">Properties</th><th scope="col">Jobs done</th><th scope="col">Last job</th></tr></thead>
              <tbody>{shown.map((v) => (
                <tr key={v.id}>
                  <td><a className="el strong" href={`#/vendor/${v.id}`}>{mark(v.name)}</a><FoundIn row={vendorRow(v)} query={query} /></td>
                  <td><span className="el">{mark(v.tradeLabel)}</span></td>
                  <td><span className="el">{mark(v.cities)}</span></td>
                  <td className="n">{v.phone ? mark(contact(v.phone)) : <span className="el">{mark(v.email)}</span>}</td>
                  <td className="n">{v.properties}</td>
                  <td className="n">{v.jobs}</td>
                  <td className="n">{v.lastJobAt ? date(v.lastJobAt) : <span className="muted">None yet</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty title="No matches">No vendors match these filters.</Empty>}
      </section>
      {adding && <VendorForm onClose={() => setAdding(false)} onSaved={(v) => { location.hash = `#/vendor/${v.id}`; }} />}
    </>
  );
}

export function VendorPage({ id, act }) {
  const { data: v, error } = useData(`/vendors/${id}`);
  const [dialog, setDialog] = useState(null);
  if (!v) return error ? <div className="card"><p>{error.message}</p><a className="link" href="#/vendors">Back to vendors</a></div> : <RequestSkeleton what="vendor" />;
  // The whole page is about one vendor, so its notes need no name.
  const plain = (notes) => notes.map((n) => ({ ...n, vendor: null }));
  return (
    <>
      <div className="page-head">
        <div>
          <nav aria-label="Breadcrumb" className="crumbs"><a href="#/vendors">Vendors</a> <span aria-hidden="true">/</span> <strong>{v.name}</strong></nav>
          <h1 className="request-title place-title">{v.name}</h1>
          <span className="muted">{v.tradeLabel}, {v.cities}</span>
        </div>
        <div className="actions">
          <button type="button" className="button" onClick={() => setDialog('edit')}>Edit vendor</button>
          <button type="button" className="button primary" onClick={() => setDialog('note')}><Icon name="plus" size={15} />Add note</button>
        </div>
      </div>
      <div className="grid start">
        <div className="span8 stack">
          <section className="card">
            <h2>Working with them</h2>
            <NoteList notes={plain(v.notes)} act={act} empty="Nothing written down yet. Who do you ask for? How fast do they come?" />
          </section>
          <section className="card flush">
            <div className="card-head"><h2>Past jobs <span className="n muted">{v.jobs}</span></h2></div>
            {v.pastJobs.length ? <ul className="rows">{v.pastJobs.map((j) => (
              <li key={j.id}>
                <span className="row-main"><a className="strong" href={`#/request/${j.id}`}>#{j.id} {j.summary}</a><span className="muted small">{j.resolutionNote}</span></span>
                <span className="row-side small">{j.property && <a className="strong" href={`#/property/${j.property.id}`}>{j.property.ref}</a>}<span className="muted">{j.handledBy && `${j.handledBy.name}, `}{date(j.closedAt)}</span></span>
              </li>
            ))}</ul> : <Empty title="No jobs yet">Finished requests with this vendor appear here.</Empty>}
          </section>
        </div>
        <div className="span4 stack">
          <section className="card">
            <h2>Contact</h2>
            <dl className="facts">
              {v.phone && <><dt>Phone</dt><dd className="n"><a className="link" href={`tel:${v.phone}`}>{contact(v.phone)}</a></dd></>}
              {v.email && <><dt>Email</dt><dd><a className="link" href={`mailto:${v.email}`}>{v.email}</a></dd></>}
              <dt>Cities</dt><dd>{v.cities}</dd>
            </dl>
          </section>
          <section className="card">
            <h2>Invoicing exceptions</h2>
            <NoteList notes={plain(v.invoicing)} act={act} empty="None. Invoices follow the normal process." />
          </section>
          <section className="card">
            <h2>Attached to <span className="n muted">{plural(v.attached.length, 'property', 'properties')}</span></h2>
            {v.attached.length ? <ul className="notes">{v.attached.map((p) => (
              <li key={p.id}><span className="with-tile"><Tile property={p} /><span><a className="el strong" href={`#/property/${p.id}`}>{p.ref}</a><span className="el muted small">{p.address}</span></span></span></li>
            ))}</ul> : <p className="muted small none">No properties yet.</p>}
          </section>
          {v.removedNotes.length > 0 && (
            <details className="card">
              <summary><h2>Removed notes <span className="n muted">{v.removedNotes.length}</span></h2></summary>
              <ul className="notes">{v.removedNotes.map((n) => (
                <li key={n.id}><span><span className="note-body">{n.body}</span><span className="muted small block">{n.author && `${n.author.name}, `}{date(n.createdAt)}. Removed by {n.removedBy.name}, {date(n.removedAt)}</span></span></li>
              ))}</ul>
            </details>
          )}
        </div>
      </div>
      {dialog === 'edit' && <VendorForm vendor={v} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />}
      {dialog === 'note' && <AddNote subtitle={v.name} onClose={() => setDialog(null)} act={act} choices={[
        { label: 'Working with them', note: { type: 'vendor', vendorId: v.id } },
        { label: 'Invoicing', note: { type: 'invoicing', vendorId: v.id } },
      ]} />}
    </>
  );
}

function VendorForm({ vendor, onClose, onSaved }) {
  const { refresh } = useContext(Refresh);
  const { data: options } = useData('/options');
  const [before] = useState({ name: vendor?.name ?? '', trade: vendor?.trade ?? 'general', cities: vendor?.cities ?? '', phone: vendor?.phone ?? '', email: vendor?.email ?? '' });
  const [form, setForm] = useState(before);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setError(null);
    try {
      // Only what changed here, so a colleague's edit to another field is not undone.
      const changed = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== before[k]));
      const saved = await (vendor ? api('PATCH', `/vendors/${vendor.id}`, changed) : api('POST', '/vendors', form));
      refresh();
      onSaved(saved);
    } catch (err) { setError(err); setBusy(false); }
  }
  const input = (key, label, props) => (
    <Field label={label} error={error?.field === key && error.message}><input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} /></Field>
  );
  return (
    <Dialog title={vendor ? 'Edit vendor' : 'Add vendor'} subtitle="A phone number or an email is enough." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Save vendor</button></>}>
      {input('name', 'Name', { autoFocus: true })}
      <div className="two">
        <Field label="Trade"><select value={form.trade} onChange={(e) => setForm({ ...form, trade: e.target.value })}>{(options?.categories ?? []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></Field>
        {input('cities', 'Cities', { placeholder: 'For example: Lisboa, Porto' })}
      </div>
      <div className="two">{input('phone', 'Phone', { type: 'tel' })}{input('email', 'Email', { type: 'email' })}</div>
      {error && !['name', 'cities', 'phone', 'email'].includes(error.field) && <Problem>{error.message}</Problem>}
    </Dialog>
  );
}
