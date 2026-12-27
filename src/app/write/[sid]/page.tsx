import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { sceneForWriting } from "@/server/services/writing";
import { SceneEditorClient as SceneEditor } from "@/components/writing/scene-editor-client";
import { aiAvailable } from "@/server/ai/librarian";
import { aiConfig } from "@/server/ai/config";
import { currentPageFormat } from "@/server/page-format";
import { parsePlan } from "@/lib/plan";
import { projectBookmark } from "@/server/services/bookmark";

export const metadata = { title: "執筆" };
/** AI（続き・校正・フレーズ探し）の返事を待てるようにする */
export const maxDuration = 60;

/** 執筆画面：アプリのメニューを出さず、本文だけに集中できる全画面のエディタ */
export default async function WritePage({ params, searchParams }: { params: Promise<{ sid: string }>; searchParams: Promise<{ mark?: string }> }) {
  const [{ sid }, { mark }] = await Promise.all([params, searchParams]);
  const [s, ai, pageFormat] = await Promise.all([sceneForWriting(prisma, sid), aiAvailable(prisma), currentPageFormat()]);
  if (!s) notFound();
  const [row, characters, world, rules, bookmark] = await Promise.all([
    prisma.scene.findUnique({ where: { id: s.id }, select: { summary: true, plan: true } }),
    prisma.character.findMany({
      where: { projectId: s.project.id },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, role: true, age: true, appearance: true, personality: true, speechStyle: true, goal: true },
    }),
    prisma.worldSetting.findMany({ where: { projectId: s.project.id }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, category: true, content: true } }),
    prisma.termRule.findMany({ where: { projectId: s.project.id }, orderBy: { createdAt: "asc" }, select: { preferred: true, variants: true } }),
    projectBookmark(prisma, s.project.id),
  ]);
  return (
    <SceneEditor
      // シーンを移動したら、入力中の状態を持ち越さないよう作り直す
      key={s.id}
      scene={{ id: s.id, title: s.title, status: s.status, content: s.content, updatedAt: s.updatedAt.toISOString() }}
      chapter={s.chapter}
      project={s.project}
      prev={s.prev}
      next={s.next}
      ai={{ ready: ai.ok, reason: ai.reason, providerLabel: aiConfig().providerLabel }}
      pageFormat={pageFormat}
      codex={{ characters, world }}
      terms={rules.map((r) => ({ preferred: r.preferred, variants: r.variants.split("\n").filter(Boolean) }))}
      otherLines={s.otherLines}
      bookmark={bookmark}
      jumpToMark={mark === "1"}
      plot={{ summary: row?.summary ?? "", plan: parsePlan(row?.plan), characters: characters.map((c) => ({ id: c.id, name: c.name })) }}
    />
  );
}
