import { useState } from 'react';
import { api, useData } from './api.js';
import { LANGUAGE } from './format.js';
import { FACTS, HINTS } from './PropertyPage.jsx';
import { Dialog, Field, Icon, Problem } from './ui.jsx';

const newTenant = (country) => ({ fullName: '', phone: '', email: '', language: country === 'ES' ? 'es' : 'pt', priority: false, priorityReason: '' });

/** The next free reference in a city that already has properties: LIS-048 after LIS-047. */
function nextRef(places, city) {
  const same = places.filter((p) => p.city.trim().toLowerCase() === city.trim().toLowerCase() && /^[A-Z]+-\d+$/.test(p.ref));
  if (!city.trim() || !same.length) return '';
  const [prefix] = same[0].ref.split('-');
  return `${prefix}-${String(Math.max(...same.map((p) => Number(p.ref.split('-')[1]))) + 1).padStart(3, '0')}`;
}

/** Everything the property page shows, in the same order. Requests and the log fill in as work happens. */
export function AddProperty({ places, staff, onClose }) {
  const { data: vendors } = useData('/vendors');
  const [form, setForm] = useState({ ref: '', address: '', city: '', country: 'PT', mainStaffId: '', backupStaffId: '', accessInfo: '', shutoffInfo: '', heatingInfo: '', note: '', invoicing: '' });
  const [tenants, setTenants] = useState([newTenant('PT')]);
  const [vendorIds, setVendorIds] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setTenant = (i, patch) => setTenants((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const err = (field) => error?.field === field && error.message;
  const suggested = nextRef(places, form.city);
  const city = form.city.trim().toLowerCase();
  const near = (vendors ?? []).filter((v) => !city || v.cities.toLowerCase().includes(city));
  // A vendor added before the city changed stays, so nothing chosen disappears without a word.

  const pickCountry = (country) => { set({ country }); setTenants((ts) => ts.map((t) => (t.fullName ? t : { ...t, language: country === 'ES' ? 'es' : 'pt' }))); };
  // A city we already have properties in tells the country.
  const pickCity = (value) => {
    set({ city: value });
    const known = places.find((p) => p.city.toLowerCase() === value.trim().toLowerCase());
    if (known && known.country !== form.country) pickCountry(known.country);
  };
  const blank = (t) => !t.fullName.trim() && !t.phone.trim() && !t.email.trim();

  async function save() {
    setBusy(true); setError(null);
    try {
      const p = await api('POST', '/properties', { ...form, ref: form.ref || suggested, mainStaffId: Number(form.mainStaffId) || null, backupStaffId: Number(form.backupStaffId) || null, tenants: tenants.filter((t) => !blank(t)), vendorIds });
      location.hash = `#/property/${p.id}`;
    } catch (e) { setError(e); setBusy(false); }
  }
  // The main person can't also be the backup, so each list leaves out the other's choice.
  const person = (key, label, other) => (
    <Field label={label} error={err(key)}><select value={form[key]} onChange={(e) => set({ [key]: e.target.value })}><option value="">Nobody yet</option>{staff.filter((s) => String(s.id) !== form[other]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
  );
  const shown = ['ref', 'address', 'city', 'mainStaffId', 'backupStaffId', 'note', 'invoicing'].includes(error?.field) || error?.field?.startsWith('tenants.') || error?.field in FACTS;
  return (
    <Dialog wide title="Add property" subtitle="Only the address and city are needed now. The rest can be added later on the property's page." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Add property'}</button></>}>
      <h3 className="sub first">Property</h3>
      <Field label="Address" error={err('address')}><input autoFocus required maxLength={200} value={form.address} onChange={(e) => set({ address: e.target.value })} placeholder="For example: Rua da Prata 90, 2º Esq" /></Field>
      <div className="two">
        <Field label="City" error={err('city')}><input required maxLength={80} value={form.city} onChange={(e) => pickCity(e.target.value)} /></Field>
        <Field label="Country"><select value={form.country} onChange={(e) => pickCountry(e.target.value)}><option value="PT">Portugal</option><option value="ES">Spain</option></select></Field>
      </div>
      <Field label="Reference" error={err('ref')} hint={suggested ? `Leave it empty to use ${suggested}, the next free one in ${form.city.trim()}.` : 'For example LIS-048. It must be new.'}>
        <input required={!suggested} maxLength={20} value={form.ref} onChange={(e) => set({ ref: e.target.value })} placeholder={suggested} />
      </Field>

      <h3 className="sub">People</h3>
      <div className="two">{person('mainStaffId', 'Main person', 'backupStaffId')}{person('backupStaffId', 'Backup', 'mainStaffId')}</div>

      <h3 className="sub">Property quirks</h3>
      {Object.entries(FACTS).map(([key, label]) => (
        <Field key={key} label={`${label} (optional)`} hint={HINTS[key]} error={err(key)}><textarea rows="2" maxLength={1000} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} /></Field>
      ))}
      <Field label="Good to know (optional)" hint="Anything else the next person should know about this home." error={err('note')}><textarea rows="2" maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} /></Field>

      <h3 className="sub">{tenants.length > 1 ? 'Tenants' : 'Tenant'}</h3>
      {tenants.map((t, i) => (
        <fieldset key={i} className="tenant-form" aria-label={`Tenant ${i + 1}`}>
          <div className="two">
            <Field label="Name" error={err(`tenants.${i}.fullName`)}><input required={!blank(t)} maxLength={120} value={t.fullName} onChange={(e) => setTenant(i, { fullName: e.target.value })} /></Field>
            <Field label="Language"><select value={t.language} onChange={(e) => setTenant(i, { language: e.target.value })}>{Object.entries(LANGUAGE).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
          </div>
          <div className="two">
            <Field label="Phone" error={err(`tenants.${i}.phone`)} hint="So their messages find this property."><input type="tel" maxLength={30} value={t.phone} onChange={(e) => setTenant(i, { phone: e.target.value })} placeholder={form.country === 'ES' ? '+34 612 345 678' : '+351 912 345 678'} /></Field>
            <Field label="Email" error={err(`tenants.${i}.email`)}><input type="email" maxLength={200} value={t.email} onChange={(e) => setTenant(i, { email: e.target.value })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={t.priority} onChange={(e) => setTenant(i, { priority: e.target.checked })} />Priority tenant: their requests are ranked higher</label>
          {t.priority && <Field label="Why? (optional)" error={err(`tenants.${i}.priorityReason`)}><input maxLength={200} value={t.priorityReason} onChange={(e) => setTenant(i, { priorityReason: e.target.value })} placeholder="For example: infant at home" /></Field>}
          <button type="button" className="link" onClick={() => setTenants((ts) => ts.filter((_, j) => j !== i))}>Remove this tenant</button>
        </fieldset>
      ))}
      {tenants.length < 10 && <button type="button" className="button start" onClick={() => setTenants((ts) => [...ts, newTenant(form.country)])}>{tenants.length ? 'Add another tenant' : 'Add a tenant'}</button>}

      <h3 className="sub">Vendors</h3>
      {!vendors ? <p className="muted small none">Loading vendors…</p> : near.length ? <>
        <Field label="Vendors who work here (optional)" hint={city ? `Only vendors who work in ${form.city.trim()}.` : null}>
          <select value="" onChange={(e) => setVendorIds((ids) => [...ids, Number(e.target.value)])} disabled={near.every((v) => vendorIds.includes(v.id))}>
            <option value="">{near.every((v) => vendorIds.includes(v.id)) ? 'All are added' : 'Add a vendor'}</option>
            {near.filter((v) => !vendorIds.includes(v.id)).map((v) => <option key={v.id} value={v.id}>{v.name}, {v.tradeLabel.toLowerCase()} ({v.cities})</option>)}
          </select>
        </Field>
        {vendorIds.length > 0 && <ul className="picked" aria-label="Added vendors">{vendorIds.map((id) => vendors.find((v) => v.id === id)).map((v) => (
          <li key={v.id}><span className="el">{v.name}</span><button type="button" className="icon-button" aria-label={`Remove ${v.name}`} onClick={() => setVendorIds((ids) => ids.filter((x) => x !== v.id))}><Icon name="close" size={13} /></button></li>
        ))}</ul>}
      </> : <p className="muted small none">No vendor works in {form.city.trim()} yet. Add them later from the property's page.</p>}

      <h3 className="sub">Invoicing exceptions</h3>
      <Field label="Invoicing exception (optional)" hint="For example: the owner pays the boiler service directly." error={err('invoicing')}><textarea rows="2" maxLength={1000} value={form.invoicing} onChange={(e) => set({ invoicing: e.target.value })} /></Field>
      {error && !shown && <Problem>{error.message}</Problem>}
    </Dialog>
  );
}
