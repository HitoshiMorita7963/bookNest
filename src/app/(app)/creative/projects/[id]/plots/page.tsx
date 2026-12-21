import Link from "next/link";
import { prisma } from "@/lib/db";
import { cn } from "@/lib/utils";
import { EmptyState, SectionTitle } from "@/components/books/bits";
import { ChapterSheetButton, DeleteItemButton, MoveButtons, PlotSheetButton } from "@/components/creative/project-forms";
import { PlanBoard } from "@/components/creative/plan-board";
import { SceneMap } from "@/components/creative/scene-map";
import { PlotImportButtons } from "@/components/creative/plot-import";
import { planBoard } from "@/server/services/plan";
import { parseFlowNotes } from "@/lib/flow-sheet";
import { foreshadowThreads, sceneMap } from "@/server/services/scene-map";
import { ForeshadowList } from "@/components/creative/foreshadow-list";
import { StoryTimeline } from "@/components/creative/story-timeline";
import { storyTimeline } from "@/server/services/story-timeline";
import { SceneStatusBadge } from "@/components/creative/bits";

export const metadata = { title: "プロット" };

/**
 * プロットタブ
 * - マップ：シーンを本文の順番（一本の糸）に並べ、伏線・回想などのつながりを線でつなぐ
 * - 時系列：シーンを作中の時間の順に並べ替え、本文の順と入れ替わったところ（回想など）を見る
 * - 伏線：マップの「伏線」のつながりを一覧にし、回収できているかを見る
 * - 5W1H：章・シーンごとに 5W1H と人物の感情の流れを書く（open のシーンを開いておく）
 * - 全体の流れ：起承転結などの大きな流れ（これまでのプロット項目）
 */
export default async function PlotsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; open?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const view = sp.view === "list" || sp.open ? "list" : sp.view === "threads" ? "threads" : sp.view === "time" ? "time" : "map";
  const [plots, board, map, timeline] = await Promise.all([
    prisma.plot.findMany({ where: { projectId: id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    view === "list" ? planBoard(prisma, id) : null,
    view !== "list" ? sceneMap(prisma, id) : null,
    view === "time" ? storyTimeline(prisma, id) : null,
  ]);
  const base = `/creative/projects/${id}/plots`;
  const hasChapters = view === "list" ? board!.chapters.length > 0 : map!.chapters.length > 0;
  return (
    <div className="space-y-8">
      <section aria-label="章・シーンのプロット">
        <SectionTitle action={<ChapterSheetButton projectId={id} />}>📋 章・シーンのプロット</SectionTitle>
        <nav className="scrollbar-none mb-3 flex w-fit max-w-full overflow-x-auto rounded-full border bg-card p-0.5 text-sm" aria-label="プロットの表示">
          {(
            [
              ["map", "🗺 マップ", base],
              ["list", "📝 5W1H・感情", `${base}?view=list`],
              ["threads", "🧵 伏線", `${base}?view=threads`],
              ["time", "🕰 時系列", `${base}?view=time`],
            ] as const
          ).map(([v, label, href]) => (
            <Link key={v} href={href} aria-current={view === v ? "page" : undefined} className={cn("shrink-0 rounded-full px-2.5 py-1.5 text-[13px] whitespace-nowrap sm:px-4 sm:text-sm", view === v ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-accent")}>
              {label}
            </Link>
          ))}
        </nav>
        <PlotImportButtons projectId={id} />
        {!hasChapters ? (
          <EmptyState icon="📖" title="まだ章がありません" description="「章」から章を追加し、シーンを並べると、プロットを書いたりシーン同士をつなげたりできます。" />
        ) : view === "time" ? (
          timeline!.scenes.length ? (
            <StoryTimeline projectId={id} scenes={timeline!.scenes} jumps={timeline!.jumps} custom={timeline!.custom} />
          ) : (
            <EmptyState icon="🕰" title="まだシーンがありません" description="章にシーンを足すと、作中の時間の順に並べ替えられます。" />
          )
        ) : view === "threads" ? (
          <ForeshadowList threads={foreshadowThreads(map!)} />
        ) : view === "map" ? (
          map!.nodes.length ? (
            <SceneMap projectId={id} nodes={map!.nodes} links={map!.links} />
          ) : (
            <EmptyState icon="🎬" title="まだシーンがありません" description="「5W1H・感情」か「本文」タブから、章にシーンを追加しましょう。" />
          )
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">章・シーンごとに、何を・誰が・いつ・どこで・なぜ・どのように と、人物の感情の流れを書きます。「書く」で開いて入力すると自動で保存されます。</p>
            <PlanBoard chapters={board!.chapters} openId={sp.open} />
          </>
        )}
      </section>
    <section aria-label="全体の流れ">
      <SectionTitle action={<PlotSheetButton projectId={id} />}>🧭 全体の流れ</SectionTitle>
      {plots.length === 0 ? (
        <EmptyState icon="🧭" title="まだ全体の流れがありません" description="起承転結や大きな出来事の流れを、順番に並べていきましょう。" />
      ) : (
        <ol className="space-y-2">
          {plots.map((p, i) => {
            const n = parseFlowNotes(p.notes);
            return (
              <li key={p.id} className="rounded-2xl border bg-card p-3">
                <div className="flex items-start gap-2">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    {n.chapter ? <p className="text-xs text-muted-foreground">📖 {n.chapter}</p> : null}
                    <p className="font-semibold">{p.title}</p>
                    <SceneStatusBadge status={p.status} />
                  </div>
                  <div className="flex shrink-0 flex-col items-end sm:flex-row">
                    <MoveButtons kind="plot" id={p.id} first={i === 0} last={i === plots.length - 1} />
                    <div className="flex">
                      <PlotSheetButton projectId={id} plot={{ id: p.id, title: p.title, summary: p.summary ?? "", status: p.status, ...n }} />
                      <DeleteItemButton kind="plot" id={p.id} label={`プロット「${p.title}」`} />
                    </div>
                  </div>
                </div>
                {/* 文章はボタンの下から、幅いっぱいに出す */}
                {p.summary ? <p className="prose-note mt-2 text-[15px]">{p.summary}</p> : null}
                {(
                  [
                    ["開示", n.reveal],
                    ["狙い", n.aim],
                    ["メモ", n.memo],
                  ] as const
                ).map(([label, v]) =>
                  v ? (
                    <div key={label} className="mt-2">
                      <p className="text-xs font-semibold text-primary">{label}</p>
                      <p className="prose-note text-sm text-foreground/85">{v}</p>
                    </div>
                  ) : null,
                )}
              </li>
            );
          })}
        </ol>
      )}
      </section>
    </div>
  );
}
