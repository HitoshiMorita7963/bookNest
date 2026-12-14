"use client";

/**
 * プロットタブ：章・シーンを順番に並べ、5W1H と人物の感情の流れを一覧で見る。
 * 「書く」で開くと、その場で書ける（自動保存）。閉じると内容のまとめが表示される。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SceneStatusBadge } from "@/components/creative/bits";
import { ChapterSheetButton, DeleteItemButton, SceneSheetButton } from "@/components/creative/project-forms";
import { PlanEditor } from "@/components/creative/plan-editor";
import { cn } from "@/lib/utils";
import type { Plan } from "@/lib/plan";
import type { PlanBoardChapter, PlanBoardItem } from "@/server/services/plan";

/** openId：最初から開いておく章・シーン（マップや執筆画面の「プロット」から来たとき） */
export function PlanBoard({ chapters, openId }: { chapters: PlanBoardChapter[]; openId?: string }) {
  return (
    <ol className="space-y-4" aria-label="章・シーンのプロット">
      {chapters.map((c) => (
        <li key={c.id} className="rounded-2xl border bg-card p-3">
          <PlanCard key={`${c.title}\n${c.summary}`} item={c} chapterId={c.id} initiallyOpen={c.id === openId} />
          {c.scenes.length ? (
            <ol className="mt-3 space-y-2 border-l-2 border-primary/20 pl-3">
              {c.scenes.map((s, si) => (
                <li key={s.id} className="rounded-xl border bg-background p-2.5">
                  <PlanCard key={`${s.title}\n${s.status}\n${s.summary}`} item={s} chapterId={c.id} label={String(si + 1)} initiallyOpen={s.id === openId} />
                </li>
              ))}
            </ol>
          ) : null}
          <div className="mt-2 pl-3">
            <SceneSheetButton chapterId={c.id} quiet />
          </div>
        </li>
      ))}
    </ol>
  );
}

function PlanCard({ item, chapterId, label, initiallyOpen }: { item: PlanBoardItem; chapterId: string; label?: string; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(!!initiallyOpen);
  const self = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (initiallyOpen) self.current?.scrollIntoView({ block: "start" });
  }, [initiallyOpen]);
  const [value, setValue] = useState({ summary: item.summary, plan: item.plan });
  const isChapter = item.kind === "chapter";
  return (
    <div ref={self} id={`plan-${item.id}`} className="scroll-mt-20">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {label ? <span className="text-sm font-bold text-primary tabular-nums">{label}</span> : null}
            <h3 className={cn("font-semibold", isChapter ? "text-base" : "text-[15px]")}>{isChapter ? `📖 ${item.title}` : item.title}</h3>
            {item.status ? <SceneStatusBadge status={item.status} /> : null}
          </div>
        </div>
        {/* 名前・状態の編集と削除（「何を」は入力中の内容を渡す） */}
        <div className="flex shrink-0" role="group" aria-label={`「${item.title}」の操作`}>
          {isChapter ? (
            <ChapterSheetButton projectId={item.context.projectId} chapter={{ id: item.id, title: item.title, summary: value.summary }} />
          ) : (
            <SceneSheetButton chapterId={chapterId} scene={{ id: item.id, title: item.title, status: item.status ?? "IDEA", summary: value.summary }} />
          )}
          <DeleteItemButton kind={isChapter ? "chapter" : "scene"} id={item.id} label={isChapter ? `章「${item.title}」` : `シーン「${item.title}」`} />
        </div>
        <Button
          type="button"
          variant={open ? "ghost" : "outline"}
          size="sm"
          className="shrink-0"
          aria-expanded={open}
          aria-label={open ? `「${item.title}」のプロットを閉じる` : `「${item.title}」のプロットを書く`}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <ChevronUp /> : <ChevronDown />}
          {open ? "閉じる" : "書く"}
        </Button>
      </div>
      {open ? (
        <div className="mt-3">
          <PlanEditor
            target={{ kind: item.kind, id: item.id }}
            initialSummary={value.summary}
            initialPlan={value.plan}
            context={item.context}
            onChange={setValue}
            embedded={{ title: item.title }}
          />
          <Button type="button" variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setOpen(false)}>
            <ChevronUp /> 閉じる
          </Button>
        </div>
      ) : (
        <PlanSummary summary={value.summary} plan={value.plan} characters={item.context.characters} onOpen={() => setOpen(true)} />
      )}
      {item.kind === "scene" ? (
        <Link href={`/write/${item.id}`} className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">
          <PenLine className="size-3.5" /> {item.chars ? `本文の続きを書く（${item.chars.toLocaleString()}字）` : "本文を書く"}
        </Link>
      ) : null}
    </div>
  );
}

/** 閉じているときの表示：書いた項目だけを短く（執筆画面でも使う） */
export function PlanSummary({ summary, plan, characters, onOpen }: { summary: string; plan: Plan; characters: { id: string; name: string }[]; onOpen?: () => void }) {
  const name = (id: string | null | undefined, fallback: string) => characters.find((c) => c.id === id)?.name ?? fallback;
  const who = [...plan.who.characterIds.map((id) => name(id, "")), plan.who.others].filter(Boolean).join("、");
  const rows = (
    [
      ["いつ", plan.when],
      ["どこで", plan.where],
      ["誰が", who],
      ["なぜ", plan.why],
      ["どのように", plan.how],
    ] as const
  ).filter(([, v]) => v);
  const emotions = plan.emotions
    .map((e) => ({ name: name(e.characterId, e.name) || e.name, steps: e.beats.filter((b) => b.emotions.length).map((b) => b.emotions.join("・")) }))
    .filter((e) => e.steps.length);
  if (!summary && !rows.length && !emotions.length) {
    return onOpen ? (
      <button type="button" onClick={onOpen} className="mt-1 text-left text-sm text-muted-foreground hover:text-foreground">
        まだ書いていません。「書く」から 5W1H と人物の感情を書きましょう。
      </button>
    ) : (
      <p className="mt-1 text-sm text-muted-foreground">まだプロットを書いていません。</p>
    );
  }
  return (
    <div className="mt-2 space-y-1.5 text-sm">
      {summary ? <p className="prose-note line-clamp-3 text-[15px]">{summary}</p> : null}
      {rows.length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-xs leading-5 text-muted-foreground">{k}</dt>
              <dd className="line-clamp-2 min-w-0">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {emotions.length ? (
        <ul className="space-y-1" aria-label="人物の感情の流れ">
          {emotions.map((e) => (
            <li key={e.name} className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs font-semibold">{e.name}</span>
              {e.steps.map((step, i) => (
                <span key={i} className="inline-flex items-center gap-1">
                  {i > 0 ? <ChevronDown className="size-3 -rotate-90 text-muted-foreground" aria-label="→" /> : null}
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{step}</span>
                </span>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
