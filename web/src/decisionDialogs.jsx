import { useState } from 'react';
import { useData } from './api.js';
import { ACTIONS, TYPES, euros, goingFirst, replacedBy, ruleProblem, ruleText } from '../../server/domain/decisions.js';
import { anyOf } from './format.js';
import { Dialog, Field, Problem } from './ui.jsx';

const Footer = ({ onClose, busy, children }) => (
  <><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{children}</button></>
);
/** What a number box holds, in cents. Null when empty or not a number. */
export const toCents = (v) => (Number(v) > 0 ? Math.round(Number(v) * 100) : null);
const Euro = (props) => <input type="number" inputMode="decimal" min="0.01" max="1000000" step="0.01" {...props} />;
const tooShort = (s) => s.trim().length < 3;

export function AskDecision({ r, me, onClose, act }) {
  const [form, setForm] = useState({ type: 'spending', cost: '', question: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const spending = form.type === 'spending';
  const costCents = toCents(form.cost);
  const badCost = !spending ? null : !costCents ? 'Enter the total cost.'
    : costCents < r.approvedCents || (costCents === r.approvedCents && !r.askAgain)
      ? `${euros(r.approvedCents)} is already approved. ${r.askAgain ? 'Ask for at least that total.' : 'Ask only if the total is higher.'}` : null;

  const result = (d) => (d.status === 'told' ? `The rule says: ${d.rule.body}` : d.status === 'approved' ? `Approved by a rule: ${d.rule.text}`
    : d.ownerMustAgree && d.sentTo.some((s) => s.id === me.id) ? 'The owner must agree. Ask them, then record the answer here.' : `Sent to ${anyOf(d.sentTo)}`);
  async function save() {
    setTried(true);
    if (badCost || tooShort(form.question)) return;
    setBusy(true);
    if (await act('POST', `/requests/${r.id}/decisions`, { type: form.type, question: form.question, costCents }, result)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title="Ask for a decision" subtitle={`#${r.id}, ${r.summary}`} onClose={onClose} onSubmit={save} footer={<Footer onClose={onClose} busy={busy}>{busy ? 'Checking the rules…' : 'Ask'}</Footer>}>
      <fieldset className="levels kinds">
        <legend className="field-label">What is it about?</legend>
        {Object.entries(TYPES).map(([key, t]) => (
          <label key={key} className="choice"><span><input type="radio" name="type" checked={form.type === key} onChange={() => set({ type: key })} />{t.label}</span></label>
        ))}
      </fieldset>
      <Field label={spending ? 'Total cost in euros' : 'Cost in euros (optional)'} error={tried && badCost}
        hint={!spending ? null : r.askAgain ? `${euros(r.approvedCents)} was approved before the property or category changed. Ask for the same total to check it against today's rules.` : r.approvedCents ? `Already approved: ${euros(r.approvedCents)}. Enter the new total, not only the extra part.` : 'The whole cost for this request, not a part of it.'}>
        <Euro value={form.cost} onChange={(e) => set({ cost: e.target.value })} />
      </Field>
      <Field label="What do you need decided?" hint="A question that can be answered with yes or no." error={tried && tooShort(form.question) && 'Write at least 3 characters.'}>
        <textarea rows="3" maxLength={1000} value={form.question} onChange={(e) => set({ question: e.target.value })} placeholder="For example: the valve is broken. Replace it?" />
      </Field>
      <p className="muted small none">If someone is in danger, act first and ask afterwards.</p>
    </Dialog>
  );
}

/** What the form holds, as the server wants it. */
const toRule = (f) => ({ ...(f.words ? { body: f.body.trim(), propertyId: Number(f.propertyId) || null, upToCents: toCents(f.upTo), action: f.action } : {
  type: f.type, propertyId: Number(f.propertyId) || null, category: f.category || null,
  overCents: f.type === 'spending' ? toCents(f.over) : null, upToCents: f.type === 'spending' ? toCents(f.upTo) : null, action: f.action,
}), mode: f.mode || null });
const capital = (s) => s[0].toUpperCase() + s.slice(1);

/** The fields of a rule, and below them what it will do, what it replaces and what still goes first. */
function RuleFields({ form, set, withType, tried }) {
  const { data: options } = useData('/options');
  const { data: status } = useData('/status');
  const { data } = useData('/rules');
  const rule = toRule(form), live = data?.rules ?? [];
  const { words } = form, spending = words || form.type === 'spending';
  const problem = ruleProblem(rule);
  const kind = (on, title, note) => <label className="choice"><span><input type="radio" name="kind" checked={words === on} onChange={() => set({ words: on, action: on ? 'tell' : 'lead' })} />{title}</span><span className="muted small">{note}</span></label>;
  // A rule for one mode never meets a rule for the other.
  const meets = live.filter((r) => !r.mode || !rule.mode || r.mode === rule.mode);
  const replaced = problem ? [] : replacedBy(live, rule), first = problem ? [] : goingFirst(meets, rule);
  const names = { propertyRef: options?.properties.find((p) => p.id === rule.propertyId)?.ref, categoryLabel: options?.categories.find((c) => c.key === rule.category)?.label };
  return (
    <>
      <fieldset className="levels pair">
        <legend className="field-label">How do you want to write it?</legend>
        {kind(true, 'In your own words', 'AI finds the questions it fits.')}
        {kind(false, 'By type and amount', 'Works without AI.')}
      </fieldset>
      {words && status?.ai === 'none' && <p className="muted small none">AI is off now, so this rule waits until it is on. Until then, these questions go to the team lead.</p>}
      {words && <Field label="The rule" hint="One full sentence. Name every condition."><textarea rows="2" maxLength={300} value={form.body} onChange={(e) => set({ body: e.target.value })} placeholder="For example: tenants may keep one small pet if the neighbours agree" /></Field>}
      {withType && !words && <Field label="Type"><select value={form.type} onChange={(e) => set({ type: e.target.value, ...(e.target.value !== 'spending' && form.action === 'approve' && { action: 'lead' }) })}>{Object.entries(TYPES).map(([key, t]) => <option key={key} value={key}>{t.many}</option>)}</select></Field>}
      <div className={words ? undefined : 'two'}>
        <Field label="Property"><select value={form.propertyId} onChange={(e) => set({ propertyId: e.target.value })}><option value="">Any property</option>{options?.properties.map((p) => <option key={p.id} value={p.id}>{p.ref}, {p.address}</option>)}</select></Field>
        {!words && <Field label="Category"><select value={form.category} onChange={(e) => set({ category: e.target.value })}><option value="">Any category</option>{options?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></Field>}
      </div>
      {spending && <div className={words ? undefined : 'two'}>
        {!words && <Field label="Over, in euros (optional)"><Euro value={form.over} onChange={(e) => set({ over: e.target.value })} /></Field>}
        <Field hint={words ? 'Above this, the team lead decides. Empty: the usual spending rules apply to the cost.' : undefined} label={!words && form.action === 'approve' ? 'Up to, in euros' : 'Up to, in euros (optional)'}><Euro value={form.upTo} onChange={(e) => set({ upTo: e.target.value })} /></Field>
      </div>}
      <Field label="When" hint="A rule for one operating mode applies only while that mode is in force."><select value={form.mode} onChange={(e) => set({ mode: e.target.value })}><option value="">In every mode</option><option value="peak">Peak only</option><option value="quiet">Quiet only</option></select></Field>
      <Field label="What happens?"><select value={form.action} onChange={(e) => set({ action: e.target.value })}>{Object.entries(ACTIONS).filter(([key]) => (key === 'tell' ? words : spending || key !== 'approve')).map(([key, text]) => <option key={key} value={key}>{capital(text)}</option>)}</select></Field>
      {problem ? tried && <Problem>{problem}.</Problem> : options && (
        <div className="rule-text" role="status">
          <p className="strong">{ruleText(rule, names)}</p>
          {replaced.length > 0 && <p>Replaces: {replaced.map((r) => r.text).join('; ')}</p>}
          {first.length > 0 && <p>Still goes first: {first.map((r) => r.text).join('; ')}</p>}
        </div>
      )}
    </>
  );
}

export function AddRule({ onClose, act }) {
  const [form, setForm] = useState({ words: true, body: '', type: 'spending', propertyId: '', category: '', over: '', upTo: '', action: 'tell', mode: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save() {
    setTried(true);
    if (ruleProblem(toRule(form))) return;
    setBusy(true);
    if (await act('POST', '/rules', toRule(form), 'Rule added')) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title="Add rule" subtitle="It applies to decisions asked from now on." onClose={onClose} onSubmit={save} footer={<Footer onClose={onClose} busy={busy}>Add rule</Footer>}>
      <RuleFields form={form} set={(patch) => setForm((f) => ({ ...f, ...patch }))} withType tried={tried} />
    </Dialog>
  );
}

/** @param d the decision as it was when the dialog opened. The page behind keeps refreshing. */
export function AnswerDecision({ d, answer, me, onClose, act }) {
  const approve = answer === 'approved', owner = d.ownerMustAgree;
  const auto = approve && d.type === 'spending';
  const [reason, setReason] = useState('');
  const [asRule, setAsRule] = useState(false);
  const [form, setForm] = useState({
    words: !auto, body: '', type: d.type, propertyId: String(d.request.property?.id ?? ''), category: d.request.category, over: '', upTo: auto ? String(d.costCents / 100) : '', action: auto ? 'approve' : 'tell', mode: '',
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save() {
    setTried(true);
    if (tooShort(reason) || (asRule && ruleProblem(toRule(form)))) return;
    setBusy(true);
    const done = `${approve ? 'Approved' : 'Declined'}${asRule ? '. The rule applies from now on.' : ''}`;
    if (await act('POST', `/decisions/${d.id}/answer`, { answer, reason, ...(asRule && { rule: toRule(form) }) }, done)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title={owner ? (approve ? 'Owner agreed' : 'Owner said no') : approve ? 'Approve' : 'Decline'} subtitle={`${d.costCents ? `${euros(d.costCents)}. ` : ''}${d.question}`} onClose={onClose} onSubmit={save}
      footer={<Footer onClose={onClose} busy={busy}>{owner ? 'Save answer' : approve ? 'Approve' : 'Decline'}</Footer>}>
      <Field label={owner ? 'What did the owner say?' : 'Why?'} hint="Shown to whoever decides something similar next time." error={tried && tooShort(reason) && 'Write at least 3 characters.'}>
        <textarea rows="3" autoFocus maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={owner ? 'For example: agreed by phone, wants a copy of the invoice' : approve ? 'For example: cheaper than another repair' : 'For example: get a second quote first'} />
      </Field>
      {me.role === 'lead' && !owner && (
        <div className="own">
          <label className="check"><input type="checkbox" checked={asRule} onChange={(e) => setAsRule(e.target.checked)} /><span><span className="strong">Use this as a rule next time</span><span className="muted small block">So you are not asked the same thing again.</span></span></label>
          {asRule && <RuleFields form={form} set={(patch) => setForm((f) => ({ ...f, ...patch }))} tried={tried} />}
        </div>
      )}
    </Dialog>
  );
}
