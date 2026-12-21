import { useState } from 'react';
import { MODES } from '../../server/domain/weights.js';
import { api, useData } from './api.js';
import { CHANNEL_LABEL, awayText, channelWord, contact as showContact, LEVELS, LEVEL_LABEL, plural } from './format.js';
import { buildPayload, newMessageId } from './payloads.js';
import { ChoicesSkeleton } from './skeletons.jsx';
import { Dialog, Field, Icon, Level, Problem } from './ui.jsx';

const Footer = ({ onClose, busy, children }) => (
  <><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{children}</button></>
);

export function NewRequest({ onClose, onSaved }) {
  const { data: options } = useData('/options');
  const [form, setForm] = useState({ channel: 'phone', propertyId: '', tenantId: '', text: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const tenants = options?.tenants.filter((t) => !form.propertyId || t.propertyId === Number(form.propertyId)) ?? [];

  async function save() {
    setBusy(true); setError(null);
    try {
      const r = await api('POST', '/requests', { channel: form.channel, text: form.text, propertyId: Number(form.propertyId) || null, tenantId: Number(form.tenantId) || null });
      onSaved(r);
    } catch (err) { setError(err); setBusy(false); }
  }
  const pickProperty = (propertyId) => {
    const living = options.tenants.filter((t) => t.propertyId === Number(propertyId));
    set({ propertyId, tenantId: living.length === 1 ? String(living[0].id) : '' });
  };

  return (
    <Dialog title="Log a call or visit" subtitle="For a request that didn't come as a message. It is ranked when you save." onClose={onClose} onSubmit={save} footer={<Footer onClose={onClose} busy={busy}>{busy ? 'Ranking…' : 'Save request'}</Footer>}>
      <Field label="What is the problem?" error={error?.field === 'text' && error.message}>
        <textarea rows="4" autoFocus value={form.text} onChange={(e) => set({ text: e.target.value })} placeholder="For example: water dripping under the kitchen sink" />
      </Field>
      <div className="two">
        <Field label="Property"><select value={form.propertyId} onChange={(e) => pickProperty(e.target.value)}><option value="">Not known yet</option>{options?.properties.map((p) => <option key={p.id} value={p.id}>{p.ref}, {p.address}</option>)}</select></Field>
        <Field label="Tenant" error={error?.field === 'tenantId' && error.message}><select value={form.tenantId} onChange={(e) => set({ tenantId: e.target.value })}><option value="">Not known yet</option>{tenants.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}</select></Field>
      </div>
      <Field label="How did it come in?"><select value={form.channel} onChange={(e) => set({ channel: e.target.value })}><option value="phone">Phone</option><option value="in_person">In person</option></select></Field>
      {error && !['text', 'tenantId'].includes(error.field) && <Problem>{error.message}</Problem>}
    </Dialog>
  );
}

const UNKNOWN = { whatsapp: '+34 699 100 200', email: 'someone.new@example.com' };
const OTHER = 'other';

export function Simulate({ onClose, refresh, ai }) {
  const { data: samples } = useData('/demo/messages');
  const { data: options } = useData('/options');
  const [picked, setPicked] = useState('gas');
  const [own, setOwn] = useState({ channel: 'whatsapp', from: '', text: '' });
  const [sent, setSent] = useState(null); // { payload, channel, request, repeated }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const contact = own.channel === 'email' ? 'email' : 'phone';
  const refOf = (t) => options.properties.find((p) => p.id === t.propertyId)?.ref ?? '';
  // By property, so a newly added home is easy to find: "LIS-048, Beatriz Lopes".
  const senders = options?.tenants.filter((t) => t[contact]).map((t) => ({ ...t, ref: refOf(t) })).sort((a, b) => a.ref.localeCompare(b.ref) || a.fullName.localeCompare(b.fullName)) ?? [];
  const typing = own.from === OTHER || (own.from && !senders.some((t) => t[contact] === own.from));
  const property = (from) => {
    const key = (s) => (s?.includes('@') ? s.toLowerCase() : s?.replace(/\D/g, ''));
    const t = options?.tenants.find((x) => key(x.phone) === key(from) || (x.email && key(x.email) === key(from)));
    return t ? `${t.fullName}, ${options.properties.find((p) => p.id === t.propertyId)?.ref}` : `${from}, not a known tenant`;
  };

  // The same call a real channel would make: straight to the webhook.
  async function deliver(channel, payload) {
    setBusy(true); setError(null);
    try {
      const { results } = await api('POST', `/inbound/${channel}`, payload);
      const { requestId, repeated } = results[0];
      // It may have gone to a colleague who is away while someone else covers: then it is not ours to open.
      const request = await api('GET', `/requests/${requestId}`).catch((err) => { if (err.status === 404) return { id: requestId, hidden: true }; throw err; });
      setSent({ channel, payload, repeated, request });
      refresh();
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  function send() {
    const m = picked === 'own' ? { ...own, from: (own.from === OTHER ? '' : own.from.trim()) || UNKNOWN[own.channel], text: own.text.trim() } : samples?.find((s) => s.id === picked);
    if (!m?.text && !m?.type) { setError('Write a message first.'); return; }
    deliver(m.channel, buildPayload({ ...m, id: newMessageId(m.channel) }));
  }

  return (
    <Dialog wide title="Simulate incoming message" subtitle="Plays the part of WhatsApp or email. The message goes to the app's real webhook." onClose={onClose} onSubmit={send}
      footer={<><button type="button" className="button" onClick={onClose}>Close</button>
        {sent && <button type="button" className="button" disabled={busy} onClick={() => deliver(sent.channel, sent.payload)}>Send again, same message ID</button>}
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button></>}>
      {sent && (
        <div className={`sent${sent.repeated ? ' repeated' : ''}`} role="status">
          <Icon name={sent.repeated ? 'copy' : 'check'} size={18} />
          <div>
            {sent.repeated
              ? <p><strong>Ignored.</strong> This message ID was already received as request #{sent.request.id}, so no second request was created.</p>
              : sent.request.hidden ? <p><strong>Request #{sent.request.id} created.</strong> It went to the property's main person, who is away while a colleague covers, so you can't open it.</p>
              : <p><strong>Request #{sent.request.id} created.</strong> Priority: {LEVEL_LABEL[sent.request.level]}{sent.request.needsCheck && ', needs to be checked'}{sent.request.duplicateOf ? `. Possible duplicate of #${sent.request.duplicateOf}` : ''}.</p>}
            {!sent.request.hidden && <a className="link" href={`#/request/${sent.request.id}`} onClick={onClose}>Open request #{sent.request.id}</a>}
            <details><summary>What the webhook received</summary><pre>POST /api/inbound/{sent.channel}{'\n'}{JSON.stringify(sent.payload, null, 2)}</pre></details>
          </div>
        </div>
      )}
      <fieldset className="samples">
        <legend className="sr">Message</legend>
        {!samples && <ChoicesSkeleton n={11} />}
        {samples?.map((s) => (
          <label key={s.id} className="choice">
            <input type="radio" name="sample" checked={picked === s.id} onChange={() => setPicked(s.id)} />
            <span><span className="el strong" title={s.title ?? s.text}>{s.title ?? s.text}</span><span className="el muted small">{CHANNEL_LABEL[s.channel]}, {property(s.from)}</span></span>
            <span className="tag">{s.label}</span>
          </label>
        ))}
        <label className="choice">
          <input type="radio" name="sample" checked={picked === 'own'} onChange={() => setPicked('own')} />
          <span><span className="strong">Write your own message</span><span className="el muted small">Choose who sends it and what it says</span></span>
        </label>
      </fieldset>
      {picked === 'own' && (
        <div className="own">
          <div className="two">
            <Field label="Channel"><select value={own.channel} onChange={(e) => setOwn({ ...own, channel: e.target.value, from: '' })}><option value="whatsapp">WhatsApp</option><option value="email">Email</option></select></Field>
            <Field label="Sender"><select value={typing ? OTHER : own.from} onChange={(e) => setOwn({ ...own, from: e.target.value })}><option value="">Unknown sender, {UNKNOWN[own.channel]}</option><option value={OTHER}>Another {own.channel === 'email' ? 'email' : 'number'}…</option>{senders.map((t) => <option key={t.id} value={t[contact]}>{t.ref}, {t.fullName}</option>)}</select></Field>
          </div>
          {typing && <Field label={own.channel === 'email' ? 'Email' : 'Phone number'} hint={own.channel === 'email' ? "A tenant's email finds their property." : 'With the country code, as WhatsApp sends it. A tenant\'s number finds their property.'}><input autoFocus type={own.channel === 'email' ? 'email' : 'tel'} value={own.from === OTHER ? '' : own.from} onChange={(e) => setOwn({ ...own, from: e.target.value || OTHER })} placeholder={UNKNOWN[own.channel]} /></Field>}
          <Field label="Message" hint={ai === 'mock' ? 'Mock AI only knows the sample messages, so keyword rules rank yours.' : 'English, Portuguese or Spanish'}>
            <textarea rows="3" value={own.text} onChange={(e) => setOwn({ ...own, text: e.target.value })} />
          </Field>
        </div>
      )}
      {error && <Problem>{error}</Problem>}
    </Dialog>
  );
}

/** The team lead chooses who handles a request. How much each person has already is shown, so the work is spread. */
export function AssignTo({ r, me, staff, onClose, act }) {
  const { data } = useData('/requests');
  const [busy, setBusy] = useState(false);
  const load = (s) => {
    const theirs = data?.items.filter((i) => i.assignee?.id === s.id) ?? [];
    const late = theirs.filter((i) => i.overdue).length;
    return `${plural(theirs.length, 'open request')}${late ? `, ${late} late` : ''}`;
  };
  async function give(s) {
    setBusy(true);
    if (await act('PATCH', `/requests/${r.id}`, { assigneeId: s.id }, `Assigned to ${s.id === me.id ? 'you' : s.name}`)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog narrow title="Assign to" subtitle={`#${r.id}, ${r.summary}`} onClose={onClose} footer={<button type="button" className="button" onClick={onClose}>Cancel</button>}>
      <ul className="assign-list">{staff.map((s) => (
        <li key={s.id}>
          <button type="button" className="choice" disabled={busy || s.id === r.assignee?.id} onClick={() => give(s)}>
            <span><span className="strong">{s.name}{s.id === me.id && ' (you)'}</span><span className="muted small block">{s.away ? awayText(s.away) : data ? load(s) : ' '}</span></span>
            {s.id === r.assignee?.id && <span className="tag">Has it now</span>}
          </button>
        </li>
      ))}</ul>
    </Dialog>
  );
}

/** Link a request to a property, or correct it. @param start the property suggested from the message, if any */
export function PickProperty({ r, start, properties, onClose, act }) {
  const [propertyId, setPropertyId] = useState(String(start ?? r.property?.id ?? ''));
  const [remember, setRemember] = useState(!r.property || Boolean(r.rememberedFor));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save() {
    setTried(true);
    if (!propertyId) return;
    setBusy(true);
    if (await act('PATCH', `/requests/${r.id}`, { propertyId: Number(propertyId), ...(r.canRemember && { rememberSender: remember }) }, 'Property saved')) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title={r.property ? 'Change property' : 'Link a property'} subtitle={`#${r.id}, ${r.summary}`} onClose={onClose} onSubmit={save} footer={<Footer onClose={onClose} busy={busy}>Save</Footer>}>
      <Field label="Property" error={tried && !propertyId && 'Choose a property.'}>
        <select autoFocus value={propertyId} onChange={(e) => setPropertyId(e.target.value)}><option value="" disabled>Choose a property</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.ref}, {p.address}</option>)}</select>
      </Field>
      {r.tenant && Number(propertyId) !== r.property?.id && <p className="muted small">{r.tenant.fullName} doesn't live there, so the tenant is taken off this request.</p>}
      {r.canRemember && <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span><span className="strong">Remember {showContact(r.sender)} for next time</span><span className="muted small block">New messages from this sender go straight to this property.</span></span></label>}
    </Dialog>
  );
}

// The limits of the mode the request arrived in, since that is what its new deadline will use.
const limitText = ({ hours, workingDays }) => `Start in ${hours ? plural(hours, 'hour') : plural(workingDays, 'working day')}`;

export function ChangePriority({ r, onClose, act }) {
  const [level, setLevel] = useState(null);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const badReason = reason.trim().length < 5;
  async function save() {
    setTried(true);
    if (!level || badReason) return;
    if (await act('POST', `/requests/${r.id}/level`, { level, reason }, `Priority changed to ${LEVEL_LABEL[level]}`)) onClose();
  }
  return (
    <Dialog title="Change priority" subtitle={`#${r.id}, ${r.summary}`} onClose={onClose} onSubmit={save} footer={<Footer onClose={onClose}>Change priority</Footer>}>
      {r.safetyHazard && <div className="banner"><Icon name="warning" size={16} /><p>Danger words were found: {r.reasons[0].text.toLowerCase()}. That stays on the request after you change it.</p></div>}
      <fieldset className="levels">
        <legend className="field-label">New priority</legend>
        {LEVELS.map((l) => (
          <label key={l} className="choice">
            <span><input type="radio" name="level" disabled={l === r.level} checked={level === l} onChange={() => setLevel(l)} /><Level level={l} /></span>
            <span className="muted small">{l === r.level ? 'Current' : limitText(MODES[r.mode].targets[l])}</span>
          </label>
        ))}
      </fieldset>
      {tried && !level && <Problem>Choose a new priority.</Problem>}
      <Field label="Reason" error={tried && badReason && 'Add a reason of at least 5 characters. It is saved to the activity log.'}>
        <textarea rows="3" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: gas company checked, no leak" />
      </Field>
    </Dialog>
  );
}

export function MarkDone({ r, onClose, act }) {
  const [note, setNote] = useState('');
  const [edited, setEdited] = useState({}); // a merge can add a reply while this is open
  const texts = Object.fromEntries(r.replies.map((m) => [m.requestId, edited[m.requestId] ?? m.text]));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [learned, setLearned] = useState({ type: 'property', body: '' });
  const topics = [['property', `The property, ${r.property?.ref}`], ...(r.tenant ? [['tenant', `The tenant, ${r.tenant.fullName}`]] : []),
    ...(r.contractor ? [['vendor', `The vendor, ${r.contractor.name}`]] : []), ['invoicing', 'Invoicing at this property']];
  const badNote = note.trim().length < 3;
  const badLearned = learned.body.trim().length > 0 && learned.body.trim().length < 3;
  // A colleague may take the vendor or tenant off the request while this is open.
  const gone = learned.body.trim().length > 0 && !topics.some(([key]) => key === learned.type);
  const badReply = (id) => !texts[id].trim();
  async function save() {
    setTried(true);
    if (badNote || badLearned || gone || r.replies.some((m) => badReply(m.requestId))) return;
    setBusy(true);
    if (await act('POST', `/requests/${r.id}/close`, { note, replies: texts, ...(learned.body.trim() && { learned }) }, r.replies.length ? 'Done. The reply is in Outbox.' : 'Done')) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title="Mark as done" subtitle={`#${r.id}, ${r.summary}`} onClose={onClose} onSubmit={save} footer={<Footer onClose={onClose} busy={busy}>{r.replies.length ? 'Mark as done and reply' : 'Mark as done'}</Footer>}>
      <Field label="What was done?" hint="Only your team and the reviewer see this." error={tried && badNote && 'Add a short note on what was done.'}>
        <textarea rows="2" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: replaced the radiator valve" />
      </Field>
      {r.property && (
        <div className="own">
          <Field label="Anything the next person should know? (optional)" hint="Saved as a note, so it doesn't stay only in your head." error={tried && badLearned && 'Write at least 3 characters, or leave it empty.'}>
            <textarea rows="2" maxLength={1000} value={learned.body} onChange={(e) => setLearned({ ...learned, body: e.target.value })} placeholder="For example: the valve must be replaced next time" />
          </Field>
          {learned.body.trim() && <Field label="What is it about?" error={gone && `This request no longer has a ${learned.type}. Choose again.`}><select value={gone ? '' : learned.type} onChange={(e) => setLearned({ ...learned, type: e.target.value })}>{gone && <option value="" disabled>Choose</option>}{topics.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>}
        </div>
      )}
      {r.replies.map((m) => (
        <Field key={m.requestId} label={`Reply to ${m.name ?? showContact(m.to)} by ${channelWord(m.channel)}`} hint="Written in the tenant's language. You can change it." error={tried && badReply(m.requestId) && 'The reply is empty.'}>
          <textarea rows="4" value={texts[m.requestId]} onChange={(e) => setEdited({ ...edited, [m.requestId]: e.target.value })} />
        </Field>
      ))}
      {!r.replies.length && <p className="muted small">This came in by {channelWord(r.channel)}, so no automatic reply is sent.</p>}
    </Dialog>
  );
}
