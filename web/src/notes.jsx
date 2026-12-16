import { useState } from 'react';
import { date } from './format.js';
import { Dialog, Field, Icon, askFirst } from './ui.jsx';

/** Who wrote a note and when is always visible: it tells the reader whom to ask. */
export function NoteList({ notes, act, empty }) {
  if (!notes.length) return empty ? <p className="muted small none">{empty}</p> : null;
  const remove = async (n) => {
    const everywhere = n.vendor ? ` It is about ${n.vendor.name}, so it goes for every property.` : '';
    if (await askFirst({ title: 'Remove this note?', quote: n.body, text: `It leaves the page but stays on record.${everywhere}`, button: 'Remove' })) act('DELETE', `/notes/${n.id}`, undefined, 'Note removed');
  };
  return (
    <ul className="notes">
      {notes.map((n) => (
        <li key={n.id}>
          <span><span className="note-body">{n.body}</span><span className="muted small block">{n.vendor && <b>{n.vendor.name}. </b>}{n.author ? `${n.author.name}, ` : ''}{date(n.createdAt)}</span></span>
          {act && <button type="button" className="quiet" aria-label={`Remove note: ${n.body}`} title="Remove note" onClick={() => remove(n)}><Icon name="close" size={14} /></button>}
        </li>
      ))}
    </ul>
  );
}

/** @param choices [{ label, note: { type, propertyId | tenantId | vendorId } }]: what the note can be about */
export function AddNote({ subtitle, choices, onClose, act }) {
  // Kept as they were on opening: the page behind refreshes, and a changed list would move the choice to something else.
  const [options] = useState(choices);
  const [about, setAbout] = useState(0);
  const [body, setBody] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const bad = body.trim().length < 3;
  async function save() {
    setTried(true);
    if (bad) return;
    setBusy(true);
    if (await act('POST', '/notes', { ...options[about].note, body }, 'Note added')) onClose();
    else setBusy(false);
  }
  return (
    <Dialog title="Add note" subtitle={subtitle} onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Add note</button></>}>
      <Field label="What is it about?"><select value={about} onChange={(e) => setAbout(Number(e.target.value))}>{options.map((c, i) => <option key={c.label} value={i}>{c.label}</option>)}</select></Field>
      <Field label="Note" hint="Write it for a colleague who has never been here." error={tried && bad && 'Write at least 3 characters.'}>
        <textarea rows="3" autoFocus maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="For example: the water valve is behind the washing machine" />
      </Field>
    </Dialog>
  );
}
