"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, NativeSelect } from "@/components/ui/form-controls";
import { QUOTE_KINDS, type QuoteKind } from "@/lib/quote-kinds";
import { cn } from "@/lib/utils";
import { changeQuoteKindsAction } from "@/server/actions/quotes";

export interface BulkQuote {
  id: string;
  text: string;
  book: string | null;
  kinds: QuoteKind[];
}

/** フレーズの一覧で複数選び、まとめて分類を付ける・外す */
export function QuoteBulkKinds({ quotes }: { quotes: BulkQuote[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [kind, setKind] = useState<QuoteKind>(QUOTE_KINDS[0]);
  const [pending, start] = useTransition();
  // 絞り込みを変えて一覧から消えたものは、選んでいないものとして扱う
  const ids = picked.filter((id) => quotes.some((q) => q.id === id));
  const all = quotes.length > 0 && ids.length === quotes.length;

  const apply = (on: boolean) =>
    start(async () => {
      const res = await changeQuoteKindsAction(ids, kind, on);
      if (!res.ok) return void toast.error(res.error);
      if (!res.data.changed) return void toast.info(on ? `どれにも「${kind}」が付いています` : `「${kind}」が付いたものはありません`);
      toast.success(on ? `${res.data.changed}件に「${kind}」を付けました` : `${res.data.changed}件から「${kind}」を外しました`);
      setPicked([]);
      router.refresh();
    });

  return (
    <div className="space-y-3 pb-24">
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <Checkbox checked={all} onCheckedChange={(c) => setPicked(c === true ? quotes.map((q) => q.id) : [])} />
        表示中の{quotes.length}件をすべて選ぶ
      </label>
      <ul className="space-y-2">
        {quotes.map((q) => {
          const on = ids.includes(q.id);
          return (
            <li key={q.id}>
              <label className={cn("flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-3", on && "border-primary bg-primary/5")}>
                <Checkbox className="mt-1" checked={on} onCheckedChange={(c) => setPicked(c === true ? [...ids, q.id] : ids.filter((x) => x !== q.id))} />
                <span className="min-w-0 flex-1">
                  <span className="quote-text line-clamp-3 text-[15px]">{q.text}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {q.book ? <span>『{q.book}』</span> : null}
                    {q.kinds.length ? (
                      q.kinds.map((k) => (
                        <span key={k} className="rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                          {k}
                        </span>
                      ))
                    ) : (
                      <span>分類なし</span>
                    )}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-2xl border bg-background p-3 shadow-md lg:bottom-4">
        <span className="text-sm font-medium tabular-nums" aria-live="polite">
          {ids.length}件を選択中
        </span>
        <NativeSelect aria-label="付ける分類" value={kind} onChange={(e) => setKind(e.target.value as QuoteKind)} className="h-9 w-auto py-0 pr-8 pl-3 text-sm">
          {QUOTE_KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </NativeSelect>
        <Button size="sm" disabled={!ids.length || pending} onClick={() => apply(true)}>
          {pending ? <Loader2 className="animate-spin" /> : null}付ける
        </Button>
        <Button size="sm" variant="outline" disabled={!ids.length || pending} onClick={() => apply(false)}>
          外す
        </Button>
      </div>
    </div>
  );
}
