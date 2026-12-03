/**
 * "How should we refer to Omar?" Optional, asked of the parent in setup and Settings,
 * never of the child. Parent-facing copy then mixes the name and the pronoun ("Omar
 * planned it. You'll see his list first"); with no answer, or "just use the name",
 * it is the name every time.
 */
import { useState } from "react";
import type { Pronoun } from "./api";

export interface Refer {
  /** "Omar" / "he" / "she" / "they" */
  they: string;
  /** "Omar" / "him" / "her" / "them" */
  them: string;
  /** "Omar's" / "his" / "her" / "their" */
  their: string;
  /** Verb agreement after `they`: "is" or "are", "has" or "have". */
  is: string;
  has: string;
}

/** How to refer to the child the second time in a sentence. The first mention is always the name. */
export function refer(name: string, pronoun: Pronoun | null | undefined): Refer {
  switch (pronoun) {
    case "he": return { they: "he", them: "him", their: "his", is: "is", has: "has" };
    case "she": return { they: "she", them: "her", their: "her", is: "is", has: "has" };
    case "they": return { they: "they", them: "them", their: "their", is: "are", has: "have" };
    default: return { they: name, them: name, their: `${name}'s`, is: "is", has: "has" };
  }
}

export const PRONOUN_CHOICES: { v: Pronoun; label: string }[] = [
  { v: "he", label: "He / him" },
  { v: "she", label: "She / her" },
  { v: "they", label: "They / them" },
  { v: "name", label: "Just use the name" },
];

/** The question, as chips. `onPick(null)` clears it. */
export function PronounPicker({ name, value, busy, onPick }: { name: string; value: Pronoun | null | undefined; busy?: boolean; onPick: (p: Pronoun | null) => void }) {
  return (
    <div className="pa-dchips pa-pronoun" role="radiogroup" aria-label={`How should we refer to ${name}?`}>
      {PRONOUN_CHOICES.map((c) => (
        <button key={c.v} type="button" role="radio" aria-checked={value === c.v} aria-pressed={value === c.v} disabled={busy} onClick={() => { onPick(value === c.v ? null : c.v); }}>{c.label}</button>
      ))}
    </div>
  );
}

/** The Settings card. Saves on tap; tapping the chosen one again clears it. */
export function PronounCard({ name, value, onSave }: { name: string; value: Pronoun | null | undefined; onSave: (p: Pronoun | null) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Pronoun | null | undefined>(value);
  return (
    <div className="pa-card">
      <span className="pa-eyebrow">How we talk about {name}</span>
      <div style={{ marginTop: 8 }}><b className="din" style={{ fontSize: 16 }}>How should we refer to {name}?</b></div>
      <div className="pa-muted" style={{ marginTop: 2 }}>Optional. Only used in what you read here; {name} never sees it.</div>
      <PronounPicker name={name} value={shown} busy={busy} onPick={(p) => { setShown(p); setBusy(true); void onSave(p).catch(() => { setShown(value); }).finally(() => { setBusy(false); }); }} />
    </div>
  );
}
