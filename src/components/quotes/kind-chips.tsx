"use client";

import { QUOTE_KINDS, type QuoteKind } from "@/lib/quote-kinds";
import { cn } from "@/lib/utils";

/** フレーズの分類を選ぶボタン（複数可） */
export function KindChips({ value, onChange }: { value: QuoteKind[]; onChange: (v: QuoteKind[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="分類">
      {QUOTE_KINDS.map((k) => {
        const on = value.includes(k);
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
            className={cn("h-9 rounded-full border px-3.5 text-sm", on ? "border-primary bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground")}
          >
            {k}
          </button>
        );
      })}
    </div>
  );
}
