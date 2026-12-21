import { useState } from 'react';
import { useData } from './api.js';
import { filterLog, propertyLink } from './filters.js';
import { LANGUAGE, contact, date, logText, mayMove, plural, staffOption } from './format.js';
import { AddNote, NoteList } from './notes.jsx';
import { RequestSkeleton } from './skeletons.jsx';
import { Dialog, Empty, Field, FilterSelect, Icon, Level, Status, askFirst } from './ui.jsx';

export const FACTS = { accessInfo: 'Access', shutoffInfo: 'Shut-offs', heatingInfo: 'Heating' };

/** The three facts. The request page shows them too. */
export const Facts = ({ of }) => (
  <dl className="facts wide">{Object.entries(FACTS).map(([key, label]) => (
    <div key={key}><dt>{label}</dt><dd>{of[key] ?? <span className="tag warn">Not recorded yet</span>}</dd></div>
  ))}</dl>
);

export function PropertyPage({ id, me, staff, act }) {
  const { data: p, error } = useData(`/properties/${id}`);
  const { data: vendors } = useData('/vendors');
  const [dialog, setDialog] = useState(null);
  if (!p) return error ? <div className="card"><p>{error.message}</p><a className="link" href={propertyLink()}>Back to properties</a></div> : <RequestSkeleton what="property" />;

  const path = `/properties/${p.id}`;
  const person = (key, label, now, other) => {
    const locked = !mayMove(me, now);
    return (
      <label className="field" title={locked ? `Only ${now.name} or a team lead can change this` : undefined}>
        <span className="field-label">{label}</span>
        <select value={now?.id ?? ''} disabled={locked} onChange={(e) => act('PATCH', path, { [key]: Number(e.target.value) || null }, `${label} changed`)}>
          <option value="">Nobody</option>{staff.filter((s) => s.id !== other?.id).map((s) => <option key={s.id} value={s.id}>{staffOption(s)}</option>)}
        </select>
      </label>
    );
  };
  const detach = async (v) => {
    if (await askFirst({ title: `Detach ${v.name} from ${p.ref}?`, text: 'Past jobs stay in the log.', button: 'Detach' })) act('DELETE', `${path}/vendors/${v.id}`, undefined, 'Vendor detached');
  };
  const others = vendors?.filter((v) => !p.vendors.some((x) => x.id === v.id)) ?? [];
  const choices = [
    { label: 'The property', note: { type: 'property', propertyId: p.id } },
    ...p.tenants.map((t) => ({ label: `${t.fullName} (tenant)`, note: { type: 'tenant', tenantId: t.id } })),
    ...p.vendors.map((v) => ({ label: `${v.name} (vendor)`, note: { type: 'vendor', vendorId: v.id } })),
    { label: 'Invoicing at this property', note: { type: 'invoicing', propertyId: p.id } },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <nav aria-label="Breadcrumb" className="crumbs"><a href={propertyLink()}>Properties</a> <span aria-hidden="true">/</span> <strong>{p.ref}</strong></nav>
          <h1 className="request-title place-title">{p.address}</h1>
          <span className="muted">{p.ref}, {p.city}</span>
          {p.importance === 'key' && <> <span className="tag" title="Its field visits go first among those due the same day with the same priority">Key property</span></>}
          {me.role === 'lead' && <> <button type="button" className="link" onClick={() => act('PATCH', path, { importance: p.importance === 'key' ? 'standard' : 'key' }, p.importance === 'key' ? 'No longer a key property' : 'Marked as a key property')}>{p.importance === 'key' ? 'Remove key mark' : 'Mark as key property'}</button></>}
        </div>
        <div className="actions people">
          {person('mainStaffId', 'Main person', p.main, p.backup)}
          {person('backupStaffId', 'Backup', p.backup, p.main)}
          <button type="button" className="button primary" onClick={() => setDialog('note')}><Icon name="plus" size={15} />Add note</button>
        </div>
      </div>

      <div className="grid start">
        <div className="span8 stack">
          <section className="card">
            <div className="card-title-row"><h2>Property quirks</h2><button type="button" className="link" onClick={() => setDialog('facts')}>Edit details</button></div>
            <Facts of={p} />
            <NoteList notes={p.notes} act={act} />
          </section>
          <section className="card flush">
            <div className="card-head"><h2>Open requests <span className="n muted">{p.openRequests.length}</span></h2></div>
            {p.openRequests.length ? <ul className="rows">{p.openRequests.map((r) => (
              <li key={r.id}>
                <span className="row-main"><a className="strong" href={`#/request/${r.id}`}>#{r.id} {r.summary}</a><span className="muted small">{r.assignee ? `Assigned to ${r.assignee.name}` : 'Nobody is assigned'}</span></span>
                <span className="row-side"><Level level={r.level} /><Status request={r} /></span>
              </li>
            ))}</ul> : <Empty title="No open requests">Nothing is waiting to be fixed at this property right now.</Empty>}
          </section>
          <Log log={p.log} />
        </div>
        <div className="span4 stack">
          <Uses p={p} me={me} onPlan={() => setDialog('use')} />
          <section className="card flush">
            <div className="card-head">
              <h2>Vendors <span className="n muted">{p.vendors.length}</span></h2>
              <select className="filter-select push" aria-label="Attach a vendor" value="" onChange={(e) => act('POST', `${path}/vendors`, { vendorId: Number(e.target.value) }, 'Vendor attached')}>
                <option value="">Attach a vendor</option>{others.map((v) => <option key={v.id} value={v.id}>{v.name}, {v.tradeLabel.toLowerCase()} ({v.cities})</option>)}
              </select>
            </div>
            {p.vendors.length ? <ul className="rows">{p.vendors.map((v) => (
              <li key={v.id}>
                <span className="row-icon"><Icon name="wrench" size={18} /></span>
                <span className="row-main"><a className="strong" href={`#/vendor/${v.id}`}>{v.name}</a><span className="muted small">{v.tradeLabel}</span>{v.phone && <span className="muted small n">{contact(v.phone)}</span>}<span className="muted small">{v.jobs ? `${plural(v.jobs, 'job')} here, last one ${date(v.lastJobAt)}` : 'No jobs here yet'}</span></span>
                <button type="button" className="quiet" aria-label={`Detach ${v.name}`} title="Detach" onClick={() => detach(v)}><Icon name="close" size={14} /></button>
              </li>
            ))}</ul> : <Empty title="No vendors yet">Attach one here, or choose one on a request.</Empty>}
          </section>
          <section className="card">
            <h2>{p.tenants.length > 1 ? 'Tenants' : 'Tenant'}</h2>
            {p.tenants.length ? p.tenants.map((t) => (
              <div className="tenant" key={t.id}>
                <span className="strong">{t.fullName}</span>{t.flag && <span className="pill level-urgent"><i />{t.flag}</span>}
                <dl className="facts">
                  <dt>Speaks</dt><dd>{LANGUAGE[t.language]}</dd>
                  {t.phone && <><dt>Phone</dt><dd className="n">{contact(t.phone)}</dd></>}
                  {t.email && <><dt>Email</dt><dd>{t.email}</dd></>}
                  <dt>History</dt><dd>{t.pastRequests.length ? <button type="button" className="link" onClick={() => setDialog({ tenant: t })}>{plural(t.pastRequests.length, 'past request')}</button> : 'No past requests'}</dd>
                </dl>
                <NoteList notes={t.notes} act={act} />
              </div>
            )) : <p className="muted small none">No tenant is registered here.</p>}
          </section>
          <section className="card">
            <h2>Invoicing exceptions</h2>
            <NoteList notes={p.invoicing} act={act} empty="None. Invoices follow the normal process." />
          </section>
        </div>
      </div>

      {dialog === 'note' && <AddNote subtitle={`${p.ref}, ${p.address}`} choices={choices} onClose={() => setDialog(null)} act={act} />}
      {dialog?.tenant && <TenantHistory tenant={dialog.tenant} onClose={() => setDialog(null)} />}
      {dialog === 'facts' && <EditFacts p={p} path={path} onClose={() => setDialog(null)} act={act} />}
      {dialog === 'use' && <PlanUse p={p} path={path} onClose={() => setDialog(null)} act={act} />}
    </>
  );
}

/** What this tenant reported before and how each was fixed, newest first. */
const TenantHistory = ({ tenant, onClose }) => (
  <Dialog title={`Past requests from ${tenant.fullName}`} onClose={onClose} footer={<button type="button" className="button" onClick={onClose}>Close</button>}>
    <ul className="notes history">{tenant.pastRequests.map((j) => (
      <li key={j.id}><span>
        <a className="strong" href={`#/request/${j.id}`}>#{j.id} {j.summary}</a>
        <span className="note-body block">{j.resolutionNote}</span>
        <span className="muted small block">{j.vendor && <><a className="link inline" href={`#/vendor/${j.vendor.id}`}>{j.vendor.name}</a>, </>}{j.handledBy && `handled by ${j.handledBy.name}, `}{date(j.closedAt)}</span>
      </span></li>
    ))}</ul>
  </Dialog>
);

export const HINTS = { accessInfo: 'Keys, codes, and the best time to visit', shutoffInfo: 'Where to turn off water, gas and power', heatingInfo: 'What it is, where it is, and how to reset it' };

function EditFacts({ p, path, onClose, act }) {
  // What the form started with. The page behind it keeps refreshing, so `p` may already hold a colleague's edit.
  const [before] = useState(() => Object.fromEntries(Object.keys(FACTS).map((k) => [k, p[k] ?? ''])));
  const [form, setForm] = useState(before);
  const [busy, setBusy] = useState(false);
  async function save() {
    // Only the fields changed here are sent, so a colleague's edit to another one is not undone.
    const changed = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== before[k]));
    if (!Object.keys(changed).length) { onClose(); return; }
    setBusy(true);
    if (await act('PATCH', path, changed, 'Details saved')) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title="Edit details" subtitle={`${p.ref}, ${p.address}. The log keeps the old text.`} onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Save</button></>}>
      {Object.entries(FACTS).map(([key, label]) => (
        <Field key={key} label={label} hint={HINTS[key]}><textarea rows="2" maxLength={1000} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></Field>
      ))}
    </Dialog>
  );
}

const KINDS = { any: 'Everything', request: 'Requests', note: 'Notes', change: 'Changes' };
const FIRST = 15;

function Log({ log }) {
  const [filters, setFilters] = useState({ person: 'any', kind: 'any' });
  const [all, setAll] = useState(false);
  const people = [...new Map(log.filter((e) => e.actor).map((e) => [String(e.actor.id), e.actor.name]))];
  const found = filterLog(log, filters);
  const shown = all ? found : found.slice(0, FIRST);
  return (
    <section className="card flush" aria-labelledby="log-title">
      <div className="card-head log-head">
        <h2 id="log-title">Log <span className="n muted">{found.length}</span></h2>
        <FilterSelect label="Person" value={filters.person} off="any" options={[['any', 'Everyone'], ...people]} onChange={(person) => setFilters({ ...filters, person })} />
        <FilterSelect label="Kind" value={filters.kind} off="any" options={KINDS} onChange={(kind) => setFilters({ ...filters, kind })} />
      </div>
      {shown.length ? <ol className="timeline log">{shown.map((e) => (
        <li key={e.key}>
          <span className="n muted">{date(e.at)}</span>
          <span className="strong">{e.actor?.name ?? <span className="muted">Automatic</span>}</span>
          <span>{logText(e)}{e.request && <a className="muted small block" href={`#/request/${e.request.id}`}>#{e.request.id} {e.request.summary}</a>}</span>
        </li>
      ))}</ol> : <Empty title={log.length ? 'No matches' : 'Nothing here yet'}>{log.length ? 'Nothing in the log matches these filters.' : 'Requests, notes and changes appear here by themselves.'}</Empty>}
      {found.length > shown.length && <div className="bell-foot"><button type="button" className="button" onClick={() => setAll(true)}>Show all {found.length}</button></div>}
    </section>
  );
}

const shownDay = (d) => date(`${d}T12:00:00Z`);
export const useText = (u) => `${u.label}${u.endsOn ? ` until ${shownDay(u.endsOn)}` : ''}`;
const USE_OPTIONS = [['holiday_let', 'Holiday let'], ['monthly_let', 'Monthly let'], ['long_let', 'Long-term let'], ['other', 'Other use']];

/** What the property is used for now, and before and after. */
function Uses({ p, me, onPlan }) {
  const others = p.uses.filter((u) => !(p.currentUse && u.startsOn === p.currentUse.startsOn));
  return (
    <section className="card">
      <div className="card-title-row"><h2>Use</h2>{mayMove(me, p.main) && <button type="button" className="link" onClick={onPlan}>Plan a use</button>}</div>
      <p className={p.currentUse ? 'strong' : 'muted'}>{p.currentUse ? useText(p.currentUse) : 'No use recorded for today'}</p>
      {others.length > 0 && <ul className="small muted">{others.map((u) => <li key={u.startsOn}>{u.label}, {shownDay(u.startsOn)} to {u.endsOn ? shownDay(u.endsOn) : 'no end date'}</li>)}</ul>}
    </section>
  );
}

function PlanUse({ p, path, onClose, act }) {
  const [form, setForm] = useState({ use: 'holiday_let', startsOn: '', endsOn: '' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    if (await act('POST', `${path}/uses`, { ...form, endsOn: form.endsOn || null }, 'Use saved')) onClose();
    else setBusy(false);
  }
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <Dialog title={`Plan a use for ${p.ref}`} subtitle="For example a holiday let in summer and a monthly let in winter. Past uses stay in the log." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Save use</button></>}>
      <Field label="Used as"><select value={form.use} onChange={set('use')} autoFocus>{USE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <div className="two">
        <Field label="First day"><input type="date" required value={form.startsOn} onChange={set('startsOn')} /></Field>
        <Field label="Last day" hint="Empty: no end date"><input type="date" value={form.endsOn} onChange={set('endsOn')} /></Field>
      </div>
    </Dialog>
  );
}
