import Link from "next/link";
import { ArrowDown } from "lucide-react";
import { EmptyState } from "@/components/books/bits";
import { cn } from "@/lib/utils";
import { THREAD_STATE_LABEL, type ForeshadowThread, type ThreadState } from "@/server/services/scene-map";

const STATE_CLASS: Record<ThreadState, string> = {
  done: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  waiting: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  unwritten: "bg-muted text-muted-foreground",
  reversed: "bg-destructive/10 text-destructive",
};
const ORDER: ThreadState[] = ["reversed", "waiting", "unwritten", "done"];

/** 伏線の一覧：伏線を張ったシーン → 回収するシーン。状態ごとの数と、本文の順の一覧 */
export function ForeshadowList({ threads }: { threads: ForeshadowThread[] }) {
  if (!threads.length) {
    return <EmptyState icon="🧵" title="まだ伏線がありません" description="「マップ」でシーンを選び、種類を「伏線 → 回収」にしてつなげると、ここに並びます。" />;
  }
  const count = (s: ThreadState) => threads.filter((t) => t.state === s).length;
  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap gap-1.5 text-xs" aria-label="伏線の状態">
        {ORDER.filter(count).map((s) => (
          <li key={s} className={cn("rounded-full px-2.5 py-1", STATE_CLASS[s])}>
            {THREAD_STATE_LABEL[s]} {count(s)}
          </li>
        ))}
      </ul>
      <ol className="space-y-2" aria-label="伏線の一覧">
        {threads.map((t) => (
          <li key={t.id} className="rounded-2xl border bg-card p-3 text-sm">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <SceneRow label="伏線" node={t.from} />
                <ArrowDown className="ml-1 size-3.5 text-muted-foreground" aria-hidden />
                <SceneRow label="回収" node={t.to} />
              </div>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs", STATE_CLASS[t.state])}>{THREAD_STATE_LABEL[t.state]}</span>
            </div>
            {t.note ? <p className="prose-note mt-2 rounded-lg bg-muted/50 px-2 py-1 text-[13px]">{t.note}</p> : null}
            {t.state === "reversed" ? <p className="mt-1 text-xs text-destructive">回収のシーンが、伏線のシーンより前にあります。つなぎ方か、シーンの順番を確かめてください。</p> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

function SceneRow({ label, node }: { label: string; node: ForeshadowThread["from"] }) {
  return (
    <p className="flex min-w-0 items-baseline gap-2">
      <span className="shrink-0 text-xs font-semibold text-primary">{label}</span>
      <Link href={`/write/${node.id}`} className="min-w-0 truncate hover:underline">
        <span className="text-xs text-muted-foreground">{node.chapterTitle} ／ </span>
        {node.title}
      </Link>
      <span className="shrink-0 text-xs text-muted-foreground">{node.chars ? `${node.chars.toLocaleString()}字` : "未執筆"}</span>
    </p>
  );
}
