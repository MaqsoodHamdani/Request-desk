import { useContext, useState } from 'react';
import { Refresh, api, useData } from './api.js';
import { date, plural } from './format.js';
import { RequestSkeleton } from './skeletons.jsx';
import { Dialog, Empty, Field, Icon, NotLoaded, Problem, askFirst } from './ui.jsx';

// Period days are plain dates: read them at noon so no timezone shifts them a day.
const day = (d) => date(`${d}T12:00:00Z`);
/** The same dates a year on: the season comes back. 29 February becomes the 28th. */
const nextYear = (d) => { const [y, m, dd] = d.split('-'); return `${Number(y) + 1}-${m}-${m === '02' && dd === '29' ? '28' : dd}`; };

export function Modes({ me, act }) {
  const { data, error } = useData('/modes');
  const [planning, setPlanning] = useState(false);
  if (!data) return error ? <NotLoaded error={error} /> : <RequestSkeleton what="modes" />;
  const lead = me.role === 'lead';
  const { current, switches, periods, modes, staffEnding, usesEnding } = data;

  async function remove(p) {
    const yes = await askFirst({ title: `Remove ${p.label}, ${day(p.startsOn)} to ${day(p.endsOn)}?`, text: 'Requests that arrived during it keep its time limits. New requests use whatever mode is in force.', button: 'Remove period' });
    if (yes) act('DELETE', `/modes/periods/${p.id}`, undefined, `${p.label} period removed`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Operating modes</h1>
          <p className="lead">The firm runs on Standard, and on Peak in the busy season. At Peak, Low jobs may wait and staff can approve more spending on their own. Normal, Urgent and Emergency jobs keep their deadlines. Each request keeps the mode it arrived in.</p>
        </div>
        {lead && <button type="button" className="button primary" onClick={() => setPlanning(true)}><Icon name="plus" size={15} />Plan a Peak</button>}
      </div>

      <div className="grid start">
        <div className="span8 stack">
          <section className="card" aria-labelledby="switches-title">
            <h2 id="switches-title">Coming switches</h2>
            {switches.length ? switches.map((s) => (
              <div className="mode-switch" key={s.on}>
                <h3>{day(s.on)}: {s.fromLabel} <span aria-hidden="true">→</span><span className="sr">to</span> {s.toLabel}</h3>
                <table className="compare">
                  <thead><tr><th scope="col">What changes for new requests</th><th scope="col">{s.fromLabel}</th><th scope="col">{s.toLabel}</th></tr></thead>
                  <tbody>{s.changes.map((c) => <tr key={c.setting}><th scope="row">{c.setting}</th><td className="n">{c.before}</td><td className="n strong">{c.after}</td></tr>)}</tbody>
                </table>
                {s.rulesOn.length > 0 && <p className="small">Rules that start to apply: {s.rulesOn.join('; ')}</p>}
                {s.rulesOff.length > 0 && <p className="small">Rules that stop: {s.rulesOff.join('; ')}</p>}
              </div>
            )) : <Empty title="No switches planned">The firm stays on Standard until a Peak is planned.</Empty>}
          </section>
          <section className="card flush" aria-labelledby="periods-title">
            <div className="card-head"><h2 id="periods-title">Planned periods</h2></div>
            {periods.length ? (
              <ul className="rows">{periods.map((p) => (
                <li key={p.id}>
                  <span className="row-main"><span className="strong">{p.label}{p.current && <> <span className="tag">Now</span></>}</span><span className="muted small">{day(p.startsOn)} to {day(p.endsOn)}{p.createdBy && `, planned by ${p.createdBy}`}</span></span>
                  {lead && !periods.some((x) => x.startsOn === nextYear(p.startsOn)) && <button type="button" className="button small-button" onClick={() => act('POST', '/modes/periods', { mode: p.mode, startsOn: nextYear(p.startsOn), endsOn: nextYear(p.endsOn) }, `${p.label} planned again for ${day(nextYear(p.startsOn))} to ${day(nextYear(p.endsOn))}`)}>Repeat next year</button>}
                  {lead && <button type="button" className="button small-button" aria-label={`Remove ${p.label}, ${day(p.startsOn)} to ${day(p.endsOn)}`} onClick={() => remove(p)}>Remove</button>}
                </li>
              ))}</ul>
            ) : <Empty title="No periods">Every day runs on the standard settings.</Empty>}
          </section>
          <section className="card flush" aria-labelledby="settings-title">
            <div className="card-head"><h2 id="settings-title">Settings by mode</h2><span className="muted small">Starting values, to tune with the firm</span></div>
            <div className="table-wrap">
              <table className="compare">
                <thead><tr><th scope="col">Setting</th>{modes.map((m) => <th scope="col" key={m.mode}>{m.label}</th>)}</tr></thead>
                <tbody>{modes[0].settings.map((s, i) => (
                  <tr key={s.setting}><th scope="row">{s.setting}</th>{modes.map((m) => <td className="n" key={m.mode}>{m.settings[i].value}</td>)}</tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        </div>
        <div className="span4 stack">
          <section className="card" aria-labelledby="now-title">
            <h2 id="now-title">Now: {current.label}</h2>
            <p className="muted">{current.until ? `Until ${day(current.until)}.` : 'Until the next planned Peak starts.'}</p>
          </section>
          <Seasonal ending={staffEnding} lead={lead} act={act} />
          <section className="card" aria-labelledby="uses-title">
            <h2 id="uses-title">Property uses that end</h2>
            {usesEnding.length ? (
              <ul className="small bare">{usesEnding.map((u) => <li key={`${u.ref}-${u.endsOn}`}>{u.ref}: {u.label} until {day(u.endsOn)}</li>)}</ul>
            ) : <p className="muted">No property has a use with an end date ahead. Plan one on the property's page.</p>}
          </section>
        </div>
      </div>

      {planning && <PlanPeriod onClose={() => setPlanning(false)} />}
    </>
  );
}

function PlanPeriod({ onClose }) {
  const { refresh } = useContext(Refresh);
  const [form, setForm] = useState({ startsOn: '', endsOn: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setError(null);
    try {
      await api('POST', '/modes/periods', { mode: 'peak', ...form });
      refresh();
      onClose();
    } catch (err) { setError(err); setBusy(false); }
  }
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <Dialog title="Plan a Peak" subtitle="From 00:00 on the first day to the end of the last, in each property's timezone." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Plan Peak</button></>}>
      <div className="two">
        <Field label="First day" error={error?.field === 'startsOn' && error.message}><input type="date" required autoFocus value={form.startsOn} onChange={set('startsOn')} /></Field>
        <Field label="Last day" error={error?.field === 'endsOn' && error.message}><input type="date" required value={form.endsOn} onChange={set('endsOn')} /></Field>
      </div>
      {error && !['startsOn', 'endsOn'].includes(error.field) && <Problem>{error.message}</Problem>}
    </Dialog>
  );
}

/** Seasonal staff: their last day, and where what they were given goes back the day after. */
function Seasonal({ ending, lead, act }) {
  const { data: staff } = useData('/staff');
  const [form, setForm] = useState({ id: '', endsOn: '' });
  const choices = (staff ?? []).filter((s) => s.role !== 'lead');
  async function save() {
    const who = choices.find((s) => s.id === Number(form.id));
    if (await act('PATCH', `/staff/${form.id}`, { endsOn: form.endsOn }, `${who.name}'s last day is set`)) setForm({ id: '', endsOn: '' });
  }
  const remove = (s) => act('PATCH', `/staff/${s.id}`, { endsOn: null }, `${s.name} stays on`);
  return (
    <section className="card" aria-labelledby="seasonal-title">
      <h2 id="seasonal-title">Seasonal staff</h2>
      <p className="muted small">Work handed to a seasonal person goes back to whoever had it the day after their last day. After that day they can no longer sign in.</p>
      {ending.length ? ending.map((s) => (
        <div className="mode-switch" key={s.id}>
          <h3>{s.name}, last day {day(s.endsOn)}{lead && <button type="button" className="button small-button" onClick={() => remove(s)}>Stays on</button>}</h3>
          {s.returns.length || s.requests ? (
            <ul className="small bare">
              {[...Map.groupBy(s.returns, (r) => r.to)].map(([to, rs]) => (
                <li key={to}>
                  <details>
                    <summary>Back to {to}: {plural(rs.length, 'property', 'properties')} ({['Main person', 'Backup'].map((role) => [role, rs.filter((r) => r.role === role).length]).filter(([, n]) => n).map(([role, n]) => `${n} as ${role.toLowerCase()}`).join(', ')})</summary>
                    {rs.map((r) => r.ref).join(', ')}
                  </details>
                </li>
              ))}
              {s.requests > 0 && <li>{plural(s.requests, 'open request')}: back to whoever handed them over</li>}
            </ul>
          ) : <p className="muted small">Nothing handed over yet.</p>}
        </div>
      )) : <p className="muted">Nobody has a last day set.</p>}
      {lead && (
        <form className="last-day" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field label="Person"><select required value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })}><option value="">Choose someone</option>{choices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="Last day"><input type="date" required value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} /></Field>
          <button type="submit" className="button start">Set last day</button>
        </form>
      )}
    </section>
  );
}
