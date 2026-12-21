"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Clock, RotateCcw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setStoryOrderAction } from "@/server/actions/creative";
import type { TimeJump, TimelineScene } from "@/server/services/story-timeline";

/**
 * 作中の時系列：シーンを作中の時間の順に並べ替える。本文の順と入れ替わっているシーン（回想・挿話）に印を付け、
 * 本文の順に読んだときに時間が戻るところを並べる
 */
export function StoryTimeline({ projectId, scenes: initial, jumps, custom }: { projectId: string; scenes: TimelineScene[]; jumps: TimeJump[]; custom: boolean }) {
  const router = useRouter();
  const [scenes, setScenes] = useState(initial);
  const [synced, setSynced] = useState(initial);
  const [pending, start] = useTransition();
  // サーバーから新しい並びが届いたら合わせる
  if (synced !== initial) {
    setSynced(initial);
    setScenes(initial);
  }

  const save = (next: TimelineScene[] | null) =>
    start(async () => {
      const before = scenes;
      if (next) setScenes(next);
      const res = await setStoryOrderAction(projectId, next ? next.map((s) => s.id) : null);
      if (!res.ok) {
        setScenes(before);
        return void toast.error(res.error);
      }
      if (!next) toast.success("本文の順に戻しました");
      router.refresh();
    });

  const move = (i: number, d: -1 | 1) => {
    const next = [...scenes];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    save(next);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">作中で起きた順にシーンを並べ替えます（本文の順は変わりません）。本文の順と入れ替わったシーンには「回想・挿話」の印が付きます。</p>
      {jumps.length ? (
        <section className="rounded-2xl border border-amber-300/60 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40" aria-label="時間が戻るところ">
          <p className="mb-1 flex items-center gap-1 font-semibold">
            <Undo2 className="size-4" aria-hidden /> 本文の順に読むと、時間が戻るところ（{jumps.length}）
          </p>
          <ul className="space-y-0.5">
            {jumps.map((j) => (
              <li key={`${j.from.id}-${j.to.id}`}>
                「{j.from.title}」→「{j.to.title}」
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <ol className="relative space-y-2 border-l-2 border-primary/20 pl-4" aria-label="作中の時系列">
        {scenes.map((s, i) => (
          <li key={s.id} className={cn("relative rounded-2xl border bg-card p-3", s.moved && "border-amber-400/70 bg-amber-50/60 dark:border-amber-700 dark:bg-amber-950/30")}>
            <span className="absolute top-4 -left-[1.4rem] size-2.5 rounded-full bg-primary" aria-hidden />
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{s.when || "「いつ」は未入力"}</span>
                </p>
                <Link href={`/creative/projects/${projectId}/plots?view=list&open=${s.id}`} className="block truncate font-semibold hover:underline">
                  {s.title}
                </Link>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>
                    本文では {s.textOrder + 1}番目（{s.chapterTitle}）
                  </span>
                  {s.moved ? <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-amber-900 dark:bg-amber-900 dark:text-amber-100">回想・挿話</span> : null}
                  {!s.chars ? <span>未執筆</span> : null}
                </p>
              </div>
              <div className="flex shrink-0">
                <Button variant="ghost" size="icon-sm" aria-label={`「${s.title}」を前の出来事にする`} disabled={pending || i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`「${s.title}」を後の出来事にする`} disabled={pending || i === scenes.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown />
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {custom ? (
        <Button variant="outline" size="sm" disabled={pending} onClick={() => save(null)}>
          <RotateCcw /> 本文の順に戻す
        </Button>
      ) : null}
    </div>
  );
}
