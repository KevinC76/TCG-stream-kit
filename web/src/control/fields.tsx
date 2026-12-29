import { useEffect, useRef, useState } from 'react';
import type { CardRef } from '../../../shared/game.ts';
import type { useMatch } from '../useMatch.ts';

export type Match = ReturnType<typeof useMatch>;
export type Kind = 'character' | 'battlefield' | 'card';
export type Slot = 'characters' | 'battlefields';
export interface Pick { slot: Slot; seat: number; index: number }
export type Found = CardRef & { detail: string };

/** The gallery uses small images; full images are only fetched for the stream. */
export const thumb = (src: string) => (src.startsWith('/img/card/') ? `${src}?s=1` : src);

/** Text input that saves when you finish typing, not on every letter. */
export function Field({ label, value, onSave, number }: { label: string; value: string | number; onSave: (v: string) => void; number?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  const latest = useRef(value);
  latest.current = value;
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  // Changes from phones or other laptops must not overwrite what is being typed.
  useEffect(() => { if (!typing.current) setDraft(String(value)); }, [value]);
  useEffect(() => { if (number && !typing.current && document.activeElement === input.current) input.current?.select(); }, [draft, number]);
  // If the message is lost or rejected, the field goes back to the real value.
  const check = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(check.current), []);
  const save = () => { typing.current = false; if (draft !== String(value)) { if (number && !/^\d+$/.test(draft)) return setDraft(String(value)); onSave(draft); clearTimeout(check.current); check.current = setTimeout(() => typing.current || setDraft(String(latest.current)), 1500); } };
  return (
    <label className="field"><span>{label}</span>
      <input ref={input} value={draft} inputMode={number ? 'numeric' : undefined} autoComplete="off" spellCheck={false} enterKeyHint="done"
        // Numbers and default names are always replaced as a whole, so there is no need to clear them first.
        onFocus={(e) => { if (number || /^Player \d$/.test(draft)) e.target.select(); }}
        onChange={(e) => { typing.current = true; clearTimeout(check.current); setDraft(e.target.value); }} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}

export function Stepper({ label, value, onSet, onAdd }: { label: string; value: number; onSet: (n: number) => void; onAdd: (d: 1 | -1) => void }) {
  return (
    <div className="stepper"><span aria-hidden>{label}</span>
      <button onClick={() => onAdd(-1)} disabled={value <= 0} aria-label={`Decrease ${label}`}>−</button>
      <Field label={label} number value={value} onSave={(v) => onSet(Number(v))} />
      <button onClick={() => onAdd(1)} aria-label={`Increase ${label}`}>+</button>
    </div>
  );
}
