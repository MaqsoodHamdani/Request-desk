import { useEffect, useRef, useState } from 'react';
import { LEVEL_LABEL, countByLevel, initials, levelSentence, statusLabel } from './format.js';

const PATHS = {
  grid: <path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z" />,
  inbox: <path d="M3 13h5l1.5 2.5h5L16 13h5M3 13l2.6-7.2A1.5 1.5 0 0 1 7 5h10a1.5 1.5 0 0 1 1.4 1L21 13v5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z" />,
  person: <><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  nobody: <><circle cx="10" cy="8" r="3.6" /><path d="M3 20c.8-3.6 3.4-5.5 7-5.5 1.3 0 2.5.3 3.5.8M16.5 15.5l4 4M20.5 15.5l-4 4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  bell: <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4" />,
  send: <path d="M20.5 3.5 3.5 10.5l6.5 3 3 6.5zM10 13.5l4-4" />,
  building: <path d="M5 20.5V4.5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M15 9.5h3.5a1 1 0 0 1 1 1v10M3 20.5h18M8.5 7.5h3M8.5 11h3M8.5 14.5h3" />,
  whatsapp: <path d="M4 5.5h16v10.5H10l-4.5 3.5V16H4z" />,
  email: <><path d="M3.5 6h17v12h-17z" /><path d="M4 6.5l8 6.5 8-6.5" /></>,
  phone: <path d="M6 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4 5.7a2 2 0 0 1 2-2.2z" />,
  reset: <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4h4" />,
  forward: <path d="M4 6l7 6-7 6zM13 6l7 6-7 6z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>,
  calendar: <path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  warning: <><path d="M12 4l9 15.5H3z" /><path d="M12 10v4M12 16.8v.2" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  copy: <path d="M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4" />,
  fork: <path d="M12 20.5v-8M12 12.5 5.5 6M12 12.5 18.5 6M5.5 10.5V6H10M14 6h4.5v4.5" />,
  wrench: <path d="M14.7 6.3a4.2 4.2 0 0 1 5.4-1.6L17.3 7.5l.4 2.1 2.1.4 2.8-2.8a4.2 4.2 0 0 1-5.7 5.2L9 20.3a2.1 2.1 0 0 1-3-3l7.9-7.9a4.2 4.2 0 0 1 .8-3.1z" transform="translate(-2 -.5)" />,
  sidebar: <path d="M4.5 5h15a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9.5 5v14" />,
  sun: <><circle cx="12" cy="12" r="3.8" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" /></>,
  moon: <path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" />,
  route: <path d="M6 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 16.5V10a3 3 0 0 1 3-3h4M18 7.5V14a3 3 0 0 1-3 3h-4" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  lock: <><path d="M6 11h12v9H6z" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></>,
  logout: <path d="M14 4.5h4.5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H14M10 8l-4 4 4 4M6 12h9" />,
};
PATHS.in_person = PATHS.person;

export const Icon = ({ name, size = 17 }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>
);

export const Level = ({ level }) => <span className={`pill level-${level}`}><i />{LEVEL_LABEL[level]}</span>;
/** Under a priority, when the app was not sure about it. */
export const NeedsCheck = ({ r }) => r.needsCheck && <span className="needs-check">Needs a check</span>;
export const Status = ({ request }) => <span className={`pill outline status-${request.status}`}><i /><span className="el">{statusLabel(request)}</span></span>;

export const Tile = ({ property }) => (
  <span className={`tile ${property ? `tile-${property.ref.slice(0, 3)}` : ''}`} aria-hidden="true">{property ? property.ref.slice(0, 3) : '?'}</span>
);
export const Avatar = ({ name, size = 24 }) => (
  <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size > 30 ? 12 : 9 }}>{initials(name)}</span>
);

export function LevelBar({ items }) {
  return (
    <span className="bar" role="img" aria-label={levelSentence(items)}>
      {countByLevel(items).map(([level, n]) => <span key={level} className={`fill-${level}`} style={{ flexGrow: n }} />)}
    </span>
  );
}

/** Filter bubbles. Each one is a link, so the browser's Back button steps through them. */
export const Bubbles = ({ options, current }) => options.map((o) => (
  <a key={o.key} href={o.href} className={`bubble${o.key === 'late' && o.count ? ' hot' : ''}`} aria-current={o.key === current ? 'true' : undefined}>{o.label}<span className="n">{o.count}</span></a>
));

/** @param options [[key, text]], or an object. An object with number-like keys would lose its order. */
export const FilterSelect = ({ label, value, off, options, onChange }) => (
  <select className={`filter-select${value === off ? '' : ' on'}`} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {(Array.isArray(options) ? options : Object.entries(options)).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select>
);

/** The firm's mark, in the menu and on the sign-in page. */
export const Logo = () => (<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2.5 28 9.5v13L16 29.5 4 22.5v-13z" fill="#2563EB" /><path d="M10 17c2-2 4-2 6 0s4 2 6 0M10 12.5c2-2 4-2 6 0s4 2 6 0" stroke="#FFF" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>);

export const Empty = ({ title, children }) => <div className="empty"><strong>{title}</strong><span>{children}</span></div>;
/** Instead of a page whose data cannot be read. */
export const NotLoaded = ({ error }) => <div className="card" role="alert"><strong>This page could not load.</strong><p className="lead">{error.message.replace(/\.$/, "")}. If the app was just updated, stop it and run npm start again.</p></div>;
export const Problem = ({ children }) => <p className="problem" role="alert">{children}</p>;

export function Field({ label, error, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="field-error" role="alert">{error}</span>}
    </label>
  );
}

/** A native modal dialog: it traps focus and closes on Escape by itself. */
export function Dialog({ title, subtitle, wide, narrow, onClose, footer, onSubmit, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : narrow ? 'narrow' : ''} aria-labelledby="dialog-title" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
        <div className="dialog-head">
          <div><h2 id="dialog-title">{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
        </div>
        <div className="dialog-body">{children}</div>
        <div className="dialog-foot">{footer}</div>
      </form>
    </dialog>
  );
}

let show;
/** Asks before something is removed. `await askFirst({ title, text, button })` is true when the person agrees. */
export const askFirst = (question) => new Promise((answer) => { show({ ...question, answer }); });

/** Shows the question. Sits once in the page, see App.jsx. */
export function AskFirst() {
  const [q, setQ] = useState(null);
  useEffect(() => { show = setQ; }, []);
  if (!q) return null;
  const reply = (yes) => { setQ(null); q.answer(yes); };
  return (
    <Dialog narrow title={q.title} onClose={() => reply(false)} onSubmit={() => reply(true)}
      footer={<><button type="button" className="button" onClick={() => reply(false)}>Cancel</button><button type="submit" className="button primary">{q.button}</button></>}>
      {q.quote && <p className="quote">{q.quote}</p>}
      <p>{q.text}</p>
    </Dialog>
  );
}
