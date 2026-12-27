"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Loader2, Quote, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { QUOTE_KINDS } from "@/lib/quote-kinds";
import { SIMILAR_MIN } from "@/lib/similar-text";
import { cn } from "@/lib/utils";
import { linkSceneQuoteAction, panelQuotesAction, similarQuotesAction, unlinkSceneQuoteAction } from "@/server/actions/creative";
import type { PanelQuote, PanelScope } from "@/server/services/quote-panel";

const SCOPES: [PanelScope, string][] = [
  ["scene", "このシーン"],
  ["project", "この作品"],
  ["favorite", "お気に入り"],
  ["all", "すべて"],
];
type Similar = Extract<Awaited<ReturnType<typeof similarQuotesAction>>, { ok: true }>["data"];

/** 執筆画面の「参考フレーズ」：保存したフレーズを、書いている横で絞り込んで見返す */
export function PhrasePanel({
  sceneId,
  getContent,
  onSelect,
  onOpen,
  onClose,
  className,
}: {
  sceneId: string;
  getContent: () => string;
  /** 本文の範囲を選んで見せる */
  onSelect: (start: number, end: number) => void;
  onOpen: (href: string) => void;
  onClose: () => void;
  className?: string;
}) {
  const [scope, setScope] = useState<PanelScope>("scene");
  const [kind, setKind] = useState<string | undefined>();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ items: PanelQuote[]; total: number; hasMore: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [one, setOne] = useState(false);
  const [at, setAt] = useState(0);
  const [similar, setSimilar] = useState<{ list: Similar; content: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const top = useRef<HTMLElement>(null);

  // 検索は、入力が止まってから行う
  useEffect(() => {
    if (q.trim() === term) return;
    const t = setTimeout(() => {
      setTerm(q.trim());
      setPage(1);
      setAt(0);
      setLoading(true);
    }, 300);
    return () => clearTimeout(t);
  }, [q, term]);

  useEffect(() => {
    let stale = false;
    panelQuotesAction(sceneId, { scope, kind, q: term, page })
      .then((res) => {
        if (stale) return;
        setFailed(!res.ok);
        if (res.ok) setData(res.data);
      })
      .catch(() => !stale && setFailed(true))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [sceneId, scope, kind, term, page, version]);

  function narrow(next: { scope?: PanelScope; kind?: string | null }) {
    if (next.scope) setScope(next.scope);
    if (next.kind !== undefined) setKind(next.kind ?? undefined);
    setPage(1);
    setAt(0);
    setLoading(true);
  }
  const reload = () => {
    setLoading(true);
    setVersion((v) => v + 1);
  };

  async function toggle(x: PanelQuote) {
    try {
      if (!x.linked) {
        const res = await linkSceneQuoteAction(sceneId, x.id);
        if (!res.ok) return void toast.error(res.error);
        toast.success("このシーンの参考にしました");
      } else {
        const res = await unlinkSceneQuoteAction(sceneId, x.id);
        if (!res.ok) return void toast.error(res.error);
        const { purpose } = res.data;
        toast.success("このシーンの参考から外しました", {
          action: {
            label: "元に戻す",
            onClick: () =>
              void linkSceneQuoteAction(sceneId, x.id, purpose)
                .then((r) => (r.ok ? reload() : void toast.error(r.error)))
                .catch(() => toast.error("元に戻せませんでした")),
          },
        });
      }
      reload();
    } catch {
      toast.error("保存できませんでした。通信状態を確かめてください");
    }
  }

  async function check() {
    setChecking(true);
    const content = getContent();
    try {
      const res = await similarQuotesAction(content);
      if (!res.ok) return void toast.error(res.error);
      setSimilar({ list: res.data, content });
      top.current?.scrollTo({ top: 0 });
    } catch {
      toast.error("調べられませんでした。通信状態を確かめてください");
    } finally {
      setChecking(false);
    }
  }
  function show(s: Similar[number]) {
    // 調べたあとに本文を直していたら、同じ文の今の場所を探す
    const now = getContent();
    const start = now === similar?.content ? s.start : now.indexOf(s.text);
    if (start < 0) return void toast.info("この部分は、もう本文にありません");
    onSelect(start, start + s.text.length);
  }

  const items = data?.items ?? [];
  const index = Math.min(at, Math.max(0, items.length - 1));
  const shown = one ? items.slice(index, index + 1) : items;
  const filtered = !!kind || !!term;

  return (
    <section ref={top} className={cn("overflow-y-auto bg-card px-4 py-3", className)} aria-label="参考フレーズ">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Quote className="size-4 text-primary" aria-hidden />
          <h2 className="text-sm font-semibold">参考フレーズ</h2>
          <span className="flex-1 text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {data ? `${data.total}件` : ""}
          </span>
          {loading && data ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="読み込み中" /> : null}
          <Button variant="ghost" size="icon-sm" aria-label="参考フレーズを閉じる" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 text-sm" role="group" aria-label="範囲">
          {SCOPES.map(([k, label]) => (
            <Chip key={k} on={scope === k} onClick={() => narrow({ scope: k })}>
              {label}
            </Chip>
          ))}
        </div>
        <div className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 text-sm" role="group" aria-label="分類">
          {QUOTE_KINDS.map((k) => (
            <Chip key={k} soft on={kind === k} onClick={() => narrow({ kind: kind === k ? null : k })}>
              {k}
            </Chip>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} aria-label="フレーズを検索" placeholder="フレーズ・本・タグ" className="h-9 min-w-0 flex-1 text-sm" />
          <Button size="sm" variant="outline" className="shrink-0 px-2.5" aria-pressed={one} onClick={() => setOne((v) => !v)}>
            {one ? "一覧" : "めくる"}
          </Button>
          <Button size="sm" variant="outline" className="shrink-0 px-2.5" disabled={checking} onClick={() => void check()} title={`本文に、保存したフレーズと${SIMILAR_MIN}字以上続けて同じところがないか調べる`}>
            {checking ? <Loader2 className="animate-spin" /> : null}似すぎチェック
          </Button>
        </div>

        {similar ? (
          <div className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm dark:border-amber-700/60 dark:bg-amber-950/30" role="status">
            <div className="flex items-start gap-2">
              <p className="flex-1">{similar.list.length ? `${similar.list.length}件のフレーズと、${SIMILAR_MIN}字以上続けて同じところがあります。` : `保存したフレーズと${SIMILAR_MIN}字以上続けて同じところはありません。`}</p>
              <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setSimilar(null)}>
                閉じる
              </button>
            </div>
            {similar.list.map((s) => (
              <button key={s.id} type="button" onClick={() => show(s)} className="block w-full rounded-lg bg-background p-2 text-left hover:bg-accent">
                <span className="quote-text line-clamp-3 text-sm">{s.text}</span>
                <span className="text-xs text-muted-foreground">
                  {s.source} ・ {s.length}字
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {failed ? (
          <div className="space-y-2 text-sm" role="alert">
            <p>フレーズを読み込めませんでした。</p>
            <Button size="sm" variant="outline" onClick={reload}>
              もう一度読み込む
            </Button>
          </div>
        ) : !data ? (
          <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" aria-label="読み込み中" />
        ) : items.length ? (
          <>
            <ul className={cn("space-y-2", loading && "opacity-60")}>
              {shown.map((x) => (
                <li key={x.id} className="space-y-2 rounded-xl border bg-background p-3">
                  <blockquote className={cn("quote-text whitespace-pre-wrap", one ? "py-3 text-lg leading-loose" : "text-[15px]")}>{x.text}</blockquote>
                  <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {x.source ? <span>{x.source}</span> : null}
                    {x.kinds.map((k) => (
                      <span key={k} className="rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                        {k}
                      </span>
                    ))}
                    {x.tags.map((t) => (
                      <span key={t}>#{t}</span>
                    ))}
                  </p>
                  {x.note ? <p className="prose-note rounded-lg bg-muted/60 p-2 text-[13px]">📝 {x.note}</p> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant={x.linked ? "secondary" : "outline"} onClick={() => void toggle(x)}>
                      {x.linked ? "このシーンから外す" : "このシーンの参考にする"}
                    </Button>
                    <button type="button" className="text-xs text-primary hover:underline" onClick={() => onOpen(`/quotes/${x.id}`)}>
                      詳細
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {one ? (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="flex-1" disabled={index === 0} onClick={() => setAt(index - 1)}>
                  <ChevronLeft /> 前へ
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {index + 1} / {data.total}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  disabled={index + 1 >= items.length}
                  onClick={() => {
                    setAt(index + 1);
                    // 読み込んだ分の終わりが近づいたら、続きを読んでおく
                    if (data.hasMore && !loading && index + 5 >= items.length) {
                      setLoading(true);
                      setPage((p) => p + 1);
                    }
                  }}
                >
                  次へ <ChevronRight />
                </Button>
              </div>
            ) : data.hasMore ? (
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                disabled={loading}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => p + 1);
                }}
              >
                さらに表示
              </Button>
            ) : null}
          </>
        ) : (
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>{filtered ? "あてはまるフレーズがありません。" : scope === "scene" ? "このシーンの参考にしたフレーズは、まだありません。" : scope === "project" ? "この作品の参考にしたフレーズは、まだありません。" : scope === "favorite" ? "お気に入りのフレーズは、まだありません。" : "フレーズをまだ保存していません。"}</p>
            {scope !== "all" ? (
              <Button size="sm" variant="outline" onClick={() => narrow({ scope: "all" })}>
                すべてのフレーズから探す
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

function Chip({ on, soft, onClick, children }: { on: boolean; soft?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("min-h-8 shrink-0 rounded-full border px-3", on ? (soft ? "border-primary bg-primary/10 font-medium text-primary" : "border-primary bg-primary text-primary-foreground") : "bg-background hover:bg-accent")}
    >
      {children}
    </button>
  );
}
