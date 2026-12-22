import { useState } from 'react';
import { useData } from './api.js';
import { date } from './format.js';
import { Dialog, Field, Icon, NotLoaded } from './ui.jsx';
import { RequestSkeleton } from './skeletons.jsx';

const day = (d) => date(`${d}T12:00:00Z`);
const ROLE = { lead: 'Team lead', coordinator: 'Coordinator', field: 'Field team' };
const SKILL = { maintenance: 'Maintenance', cleaning: 'Cleaning' };

/** The team lead's list of everyone: who works when. A last day makes someone seasonal. */
export function Team({ act }) {
  const { data, error } = useData('/team');
  const [adding, setAdding] = useState(false);
  if (!data) return error ? <NotLoaded error={error} /> : <RequestSkeleton what="modes" />;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Team</h1>
          <p className="lead">Everyone in the office and the field team. A last day makes someone seasonal: the day after it, work handed to them goes back and they can no longer sign in. Field staff are planned only between their first and last day.</p>
        </div>
        <button type="button" className="button primary" onClick={() => setAdding(true)}><Icon name="plus" size={15} />Add a person</button>
      </div>
      <section className="card">
        <div className="table-wrap">
          <table className="compare team">
            <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Works</th><th scope="col">First day</th><th scope="col">Last day</th></tr></thead>
            <tbody>{data.people.map((s) => (
              <tr key={s.id} className={s.left ? 'muted' : undefined}>
                <td><span className="strong block">{s.name}</span><span className="muted small">{s.email}</span></td>
                <td>{ROLE[s.role]}{s.endsOn && !s.left && <span className="tag">Seasonal</span>}{s.left && <span className="tag">Left</span>}</td>
                <td>{s.role === 'field' ? `${SKILL[s.skill]}, ${s.zoneLabel}, ${s.hoursPerDay}h a day` : <span className="muted">Office</span>}</td>
                <td>{s.startsOn ? day(s.startsOn) : <span className="muted">Already working</span>}</td>
                <td>{s.role === 'lead' || s.left ? (s.endsOn ? day(s.endsOn) : '') : <LastDay key={s.endsOn ?? ''} s={s} act={act} />}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      {adding && <AddPerson zones={data.zones} act={act} onClose={() => setAdding(false)} />}
    </>
  );
}

function LastDay({ s, act }) {
  const [value, setValue] = useState(s.endsOn ?? '');
  const save = (endsOn) => act('PATCH', `/staff/${s.id}`, { endsOn }, endsOn ? `${s.name}'s last day is set` : `${s.name} stays on`);
  return (
    <form className="last-day-row" onSubmit={(e) => { e.preventDefault(); save(value); }}>
      <input type="date" aria-label={`Last day for ${s.name}`} required value={value} onChange={(e) => setValue(e.target.value)} />
      {value !== (s.endsOn ?? '') && <button type="submit" className="button small-button">Save</button>}
      {s.endsOn && value === s.endsOn && <button type="button" className="button small-button" onClick={() => save(null)}>Stays on</button>}
    </form>
  );
}

function AddPerson({ zones, act, onClose }) {
  const [f, setF] = useState({ name: '', email: '', role: 'coordinator', skill: 'maintenance', homeZone: zones[0]?.key ?? '', hoursPerDay: 8, startsOn: '', endsOn: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: k === 'hoursPerDay' ? Number(e.target.value) : e.target.value });
  const field = f.role === 'field';
  async function save() {
    setBusy(true);
    const body = { ...f, startsOn: field ? f.startsOn || null : null, endsOn: f.endsOn || null };
    if (await act('POST', '/team', body, `${f.name} is on the team. They sign in with the demo password`)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog narrow title="Add a person" subtitle="Give a last day for someone hired for the season." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Add</button></>}>
      <div className="stack">
        <Field label="Name"><input required minLength={2} value={f.name} onChange={set('name')} /></Field>
        <Field label="Email" hint="What they type to sign in"><input type="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Role"><select value={f.role} onChange={set('role')}><option value="coordinator">Coordinator</option><option value="field">Field team</option></select></Field>
        {field && <>
          <Field label="Does"><select value={f.skill} onChange={set('skill')}>{Object.entries(SKILL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Day starts and ends in"><select value={f.homeZone} onChange={set('homeZone')}>{zones.map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}</select></Field>
          <Field label="Hours a day"><select value={f.hoursPerDay} onChange={set('hoursPerDay')}>{[4, 6, 8].map((h) => <option key={h} value={h}>{h}h</option>)}</select></Field>
          <Field label="First day" hint="Empty: from today"><input type="date" value={f.startsOn} onChange={set('startsOn')} /></Field>
        </>}
        <Field label="Last day" hint="Empty: permanent"><input type="date" value={f.endsOn} onChange={set('endsOn')} /></Field>
      </div>
    </Dialog>
  );
}
