"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, Loader2, SpellCheck2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PROOF_KIND_LABEL, proofread, type ProofKind, type TermRuleLite } from "@/lib/proofread";
import { proofreadSceneAction } from "@/server/actions/ai";
import type { AiProofIssue } from "@/server/ai/proofreader";
import type { AiInfo } from "./ai-assist";

const AI_TYPE_LABEL = { typo: "誤字・脱字", grammar: "文法", metaphor: "比喩", other: "その他" } as const;
/** 一覧に出す数の上限（多すぎると画面が重くなる） */
const SHOW_MAX = 200;

type AiItem = AiProofIssue & { done?: "fixed" | "ignored" };

/**
 * 校正パネル。アプリ内のチェック（繰り返し・文末・誤り・表記）は書くたびに調べ直す。
 * AI のチェックはボタンを押したときだけ、本文（選んでいればその範囲）を AI に送る。
 * 指摘を押すと本文のその場所を選び、AI の案は「直す」で本文に入れる（元に戻すで取り消せる）。
 */
export function ProofreadPanel({
  sceneId,
  ai,
  content,
  names,
  terms,
  getSelection,
  onSelect,
  onReplace,
  onClose,
}: {
  sceneId: string;
  ai: AiInfo;
  content: string;
  /** 人物の名前（繰り返しの指摘から除く） */
  names: string[];
  /** 作品の表記の決まり */
  terms: TermRuleLite[];
  getSelection: () => { start: number; end: number };
  onSelect: (start: number, end: number) => void;
  onReplace: (start: number, end: number, text: string) => void;
  onClose: () => void;
}) {
  const deferred = useDeferredValue(content);
  const issues = useMemo(() => proofread(deferred, { names, terms }), [deferred, names, terms]);
  const [kind, setKind] = useState<ProofKind | "all">("all");
  const [aiItems, setAiItems] = useState<AiItem[] | null>(null);
  const [aiScope, setAiScope] = useState("");
  const [pending, setPending] = useState(false);

  const counts = useMemo(() => {
    const c = new Map<ProofKind, number>();
    for (const i of issues) c.set(i.kind, (c.get(i.kind) ?? 0) + 1);
    return c;
  }, [issues]);
  const shown = (kind === "all" ? issues : issues.filter((i) => i.kind === kind)).slice(0, SHOW_MAX);

  async function runAi() {
    const sel = getSelection();
    const ranged = sel.end > sel.start;
    const text = ranged ? content.slice(sel.start, sel.end) : content;
    if (!text.trim()) return void toast.error("校正する本文がありません");
    setPending(true);
    const res = await proofreadSceneAction(sceneId, text);
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    setAiItems(res.data.issues);
    setAiScope(ranged ? `選んだ範囲（${text.length.toLocaleString()}字）` : "このシーン全体");
  }

  /** AI の指摘の、今の本文での位置（直しているうちに変わるので、そのつど探す） */
  const find = (quote: string) => {
    const i = content.indexOf(quote);
    return i < 0 ? null : { start: i, end: i + quote.length };
  };
  const mark = (idx: number, done: AiItem["done"]) => setAiItems((xs) => xs && xs.map((x, i) => (i === idx ? { ...x, done } : x)));

  return (
    <section className="max-h-[50dvh] shrink-0 overflow-y-auto border-t bg-card px-4 py-3" aria-label="校正">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center gap-2">
          <SpellCheck2 className="size-4 text-primary" aria-hidden />
          <h2 className="flex-1 text-sm font-semibold">校正</h2>
          <Button variant="ghost" size="icon-sm" aria-label="校正パネルを閉じる" onClick={onClose}>
            <X />
          </Button>
        </div>

        {/* AI のチェック */}
        <div className="space-y-2 rounded-xl border bg-background p-3">
          {!ai.ready ? (
            <p className="text-sm text-muted-foreground">
              {ai.reason}AIの校正（誤字・脱字・文法・比喩）は使えません。
              <Link href="/settings" className="ml-1 text-primary underline-offset-4 hover:underline">
                設定
              </Link>
              で AI 機能をオンにすると使えます。
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => void runAi()} disabled={pending} onPointerDown={(e) => e.preventDefault()}>
                {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {pending ? "読んでいます…" : aiItems ? "AIでもう一度見る" : "AIで誤字・文法・比喩を見る"}
              </Button>
              <p className="flex-1 text-xs text-muted-foreground">本文（文を選んでいればその範囲）と作品の設定を {ai.providerLabel} に送ります。</p>
            </div>
          )}
          {aiItems ? (
            aiItems.length ? (
              <ul className="space-y-2" aria-label="AIの指摘">
                {aiItems.map((x, idx) => {
                  const pos = find(x.quote);
                  return (
                    <li key={idx} className={cn("rounded-lg border p-2 text-sm", x.done && "opacity-50")}>
                      <button type="button" className="block w-full text-left" disabled={!pos} onPointerDown={(e) => e.preventDefault()} onClick={() => pos && onSelect(pos.start, pos.end)}>
                        <span className="mr-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">{AI_TYPE_LABEL[x.type]}</span>
                        <span className="font-serif">{x.quote}</span>
                        {x.suggestion ? <span className="font-serif text-primary"> → {x.suggestion}</span> : null}
                        <span className="mt-0.5 block text-xs text-muted-foreground">{x.reason}</span>
                      </button>
                      {x.done ? (
                        <p className="mt-1 text-xs text-muted-foreground">{x.done === "fixed" ? "直しました" : "そのままにします"}</p>
                      ) : !pos ? (
                        <p className="mt-1 text-xs text-muted-foreground">本文が変わったため、この場所は見つかりません</p>
                      ) : (
                        <div className="mt-1.5 flex gap-2">
                          {x.suggestion ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onPointerDown={(e) => e.preventDefault()}
                              onClick={() => {
                                onReplace(pos.start, pos.end, x.suggestion);
                                mark(idx, "fixed");
                              }}
                            >
                              <Check /> 直す
                            </Button>
                          ) : null}
                          <Button size="sm" variant="ghost" onClick={() => mark(idx, "ignored")}>
                            そのまま
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{aiScope}を見て、AIの指摘はありませんでした。</p>
            )
          ) : null}
          {aiItems?.length ? <p className="text-xs text-muted-foreground">{aiScope}を見た AI の指摘です。外れていることもあるので、確かめてから直してください。</p> : null}
        </div>

        {/* アプリ内のチェック */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="指摘の種類">
            <Chip on={kind === "all"} onClick={() => setKind("all")}>
              すべて {issues.length}
            </Chip>
            {(Object.keys(PROOF_KIND_LABEL) as ProofKind[]).map((k) => (
              <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
                {PROOF_KIND_LABEL[k]} {counts.get(k) ?? 0}
              </Chip>
            ))}
          </div>
          {shown.length ? (
            <ul className="divide-y rounded-xl border bg-background" aria-label="アプリ内のチェック">
              {shown.map((x) => (
                <li key={`${x.kind}-${x.start}-${x.end}-${x.message}`} className="flex items-center">
                  <button type="button" className="flex min-w-0 flex-1 items-start gap-2 px-3 py-2 text-left text-sm hover:bg-accent/50" onPointerDown={(e) => e.preventDefault()} onClick={() => onSelect(x.start, x.end)}>
                    <span className="mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs">{PROOF_KIND_LABEL[x.kind]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-serif">{excerpt(content, x.start, x.end)}</span>
                      <span className="block text-xs text-muted-foreground">{x.message}</span>
                    </span>
                  </button>
                  {x.fix !== undefined ? (
                    <Button size="sm" variant="outline" className="mr-2 shrink-0" aria-label={`「${content.slice(x.start, x.end)}」を「${x.fix}」に直す`} onPointerDown={(e) => e.preventDefault()} onClick={() => onReplace(x.start, x.end, x.fix!)}>
                      <Check /> 直す
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{issues.length ? "この種類の指摘はありません。" : "アプリ内のチェックでは、気になるところはありませんでした。"}</p>
          )}
          <p className="text-xs text-muted-foreground">アプリ内のチェックは、この端末の中だけで調べます（本文はどこにも送りません）。押すと本文のその場所を選びます。</p>
        </div>
      </div>
    </section>
  );
}

/** 指摘の前後を少し添えた抜き出し（1行） */
function excerpt(text: string, start: number, end: number) {
  const before = text.slice(Math.max(0, start - 8), start).replace(/^.*\n/s, "");
  const after = text.slice(end, end + 8).replace(/\n.*$/s, "");
  const body = text.slice(start, end).replace(/\n/g, "⏎");
  return `${start > before.length ? "…" : ""}${before}【${body.length > 40 ? `${body.slice(0, 40)}…` : body}】${after}`;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={cn("min-h-8 rounded-full border px-3 text-sm tabular-nums", on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent")}>
      {children}
    </button>
  );
}
