"use client";
import { useState } from "react";

/**
 * Takes the number when you leave the field or press Enter, so half-typed numbers never count.
 * With `live` it also takes every valid number while typing, for forms that have their own save button.
 */
export function NumberField({ label, value, min = 0, max = 1000, wide = false, live = false, onCommit }: { label: string; value: number; min?: number; max?: number; wide?: boolean; live?: boolean; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number" inputMode="numeric" min={min} max={max} aria-label={label} className={`field ${wide ? "w-24" : "w-18"} px-2 text-right`} value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (live && e.target.value !== "" && Number.isInteger(n) && n >= min && n <= max) onCommit(n);
      }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
      onBlur={() => {
        const n = Math.round(Number(draft));
        if (draft !== null && draft !== "" && Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)));
        setDraft(null);
      }}
    />
  );
}
