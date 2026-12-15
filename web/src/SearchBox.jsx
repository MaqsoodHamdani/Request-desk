import { useEffect, useRef, useState } from 'react';
import { foundIn, pieces, snippet } from './search.js';
import { contact } from './format.js';
import { Icon } from './ui.jsx';

/**
 * The search bar of a list. The page keeps the text in its address, a moment after typing stops.
 * "/" jumps to it, Escape clears it. `hint` says everything it covers.
 */
export function SearchBox({ label, placeholder, hint, value, onChange, count }) {
  const [text, setText] = useState(value);
  const input = useRef(null), sent = useRef(value), send = useRef(onChange);
  useEffect(() => { send.current = onChange; });
  // Changed from outside: Back, a link, Reset filters.
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => {
    if (text === sent.current) return undefined;
    const timer = setTimeout(() => { sent.current = text; send.current(text); }, 150);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea, dialog')) return;
      e.preventDefault();
      input.current.focus();
      input.current.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const clear = () => { setText(''); input.current.focus(); };
  return (
    <div className="search" role="search">
      <Icon name="search" size={15} />
      <input ref={input} type="search" aria-label={label} aria-keyshortcuts="/" placeholder={placeholder} title={hint} maxLength={100} autoComplete="off" spellCheck="false" enterKeyHint="search"
        value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && text) { e.preventDefault(); clear(); } }} />
      {text ? <button type="button" aria-label="Clear search" onClick={clear}><Icon name="close" size={14} /></button> : <kbd aria-hidden="true">/</kbd>}
      <span className="sr" role="status">{value.trim() && `${count} found`}</span>
    </div>
  );
}

/** Text with the matching parts marked. */
export const Marked = ({ text, query }) => pieces(text, query).map(([s, on], i) => (on ? <mark key={i}>{s}</mark> : s));

/** "Vendor: Fixa Lda", when the match is in something the table does not show. `children` otherwise. */
export function FoundIn({ row, query, children = null }) {
  const found = foundIn(row, query);
  if (!found) return children;
  const text = contact(found.text);
  return <span className="found" title={`${found.label}: ${text}`}><b>{found.label}:</b> <Marked text={snippet(text, query)} query={query} /></span>;
}

/** Matches that the filters hide, so a search never looks empty when the answer is one click away. */
export const Elsewhere = ({ where, links }) => links.length > 0 && (
  <p className="elsewhere"><Icon name="search" size={14} /><span>{where}:</span>{links.map(([href, text]) => <a key={href} className="link n" href={href}>{text}</a>)}</p>
);
