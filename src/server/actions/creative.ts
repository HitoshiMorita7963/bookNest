"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { PAGE_FORMAT_COOKIE, parsePageFormat } from "@/lib/page-format";
import { prisma } from "@/lib/db";
import { AppError, toUserError, type ActionResult } from "@/lib/errors";
import type { ChapterInput, CharacterInput, CreativeNoteInput, LinkInput, PlotInput, ProjectInput, SceneInput, TermRuleInput, WorldInput, ContestInput } from "@/lib/validators";
import * as creative from "@/server/services/creative";
import * as novels from "@/server/services/novels";
import * as writing from "@/server/services/writing";
import * as plan from "@/server/services/plan";
import * as sceneMap from "@/server/services/scene-map";
import * as plotSheet from "@/server/services/plot-sheet";
import * as characterSheet from "@/server/services/character-sheet";
import * as contest from "@/server/services/contest";
import * as storyTimeline from "@/server/services/story-timeline";
import * as bookmark from "@/server/services/bookmark";
import * as quotePanel from "@/server/services/quote-panel";
import type { PlanInput } from "@/lib/plan";
import { syncSheetLater } from "@/server/sheets-sync";

function done<T>(data: T): ActionResult<T> {
  revalidatePath("/", "layout");
  return { ok: true, data };
}
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return done(await fn());
  } catch (e) {
    return toUserError(e);
  }
}

/* ---------------- 創作メモ ---------------- */

export async function createCreativeNoteAction(input: CreativeNoteInput, link?: { source?: LinkInput["source"]; target?: LinkInput["target"]; purpose?: string | null }) {
  return run(async () => {
    const note = await creative.createCreativeNote(prisma, input);
    // 元になった資料（本・フレーズ・知識）とメモをつなぐ
    if (link?.source) await creative.createLink(prisma, { source: link.source, target: { kind: "note", id: note.id }, purpose: link.purpose ?? null });
    // そのまま作品（人物・シーンなど）に追加する
    if (link?.target) await creative.createLink(prisma, { source: { kind: "note", id: note.id }, target: link.target, purpose: link.purpose ?? null });
    syncSheetLater("note", note.id);
    return { id: note.id };
  });
}
export async function updateCreativeNoteAction(id: string, input: CreativeNoteInput) {
  return run(async () => {
    await creative.updateCreativeNote(prisma, id, input);
    syncSheetLater("note", id);
    return { id };
  });
}
export async function setCreativeNoteStatusAction(id: string, status: string) {
  return run(async () => {
    await creative.setCreativeNoteStatus(prisma, id, status);
    syncSheetLater("note", id);
  });
}
export async function deleteCreativeNoteAction(id: string) {
  return run(async () => {
    await creative.deleteCreativeNote(prisma, id);
    syncSheetLater("note", id);
  });
}
export async function pickCreativeNotesAction(q: string) {
  return creative.pickCreativeNotes(prisma, q.slice(0, 100));
}

/* ---------------- 紐付け ---------------- */

export async function createLinkAction(input: LinkInput) {
  return run(async () => {
    await creative.createLink(prisma, input);
    syncSheetLater("note", input.source.kind === "note" ? input.source.id : null, input.target.kind === "note" ? input.target.id : null);
  });
}
export async function updateLinkPurposeAction(id: string, purpose: string | null) {
  return run(async () => void (await creative.updateLinkPurpose(prisma, id, purpose)));
}
export async function deleteLinkAction(id: string) {
  return run(async () => {
    const l = await prisma.creativeLink.findUnique({ where: { id }, select: { noteId: true, targetNoteId: true } });
    await creative.deleteLink(prisma, id);
    syncSheetLater("note", l?.noteId, l?.targetNoteId);
  });
}
export async function listCreativeTargetsAction() {
  return creative.listCreativeTargets(prisma);
}

/* ---------------- 作品 ---------------- */

export async function createProjectAction(input: ProjectInput) {
  return run(async () => ({ id: (await novels.createProject(prisma, input)).id }));
}
export async function updateProjectAction(id: string, input: ProjectInput) {
  return run(async () => void (await novels.updateProject(prisma, id, input)));
}
export async function deleteProjectAction(id: string) {
  return run(() => novels.deleteProject(prisma, id));
}

/* ---------------- 作品内の要素 ---------------- */

export async function saveCharacterAction(projectId: string, id: string | null, input: CharacterInput) {
  return run(async () => ({ id: (id ? await novels.updateCharacter(prisma, id, input) : await novels.createCharacter(prisma, projectId, input)).id }));
}
export async function deleteCharacterAction(id: string) {
  return run(() => novels.deleteCharacter(prisma, id));
}
export async function createRelationshipAction(projectId: string, input: { fromId: string; toId: string; label: string; notes?: string }) {
  return run(async () => void (await novels.createRelationship(prisma, projectId, input)));
}
export async function deleteRelationshipAction(id: string) {
  return run(() => novels.deleteRelationship(prisma, id));
}
export async function saveWorldAction(projectId: string, id: string | null, input: WorldInput) {
  return run(async () => ({ id: (id ? await novels.updateWorld(prisma, id, input) : await novels.createWorld(prisma, projectId, input)).id }));
}
export async function saveContestAction(projectId: string, id: string | null, input: ContestInput) {
  return run(async () => ({ id: (await contest.saveContest(prisma, projectId, id, input)).id }));
}
export async function deleteContestAction(id: string) {
  return run(() => contest.deleteContest(prisma, id));
}
export async function saveTermRuleAction(projectId: string, id: string | null, input: TermRuleInput) {
  return run(async () => ({ id: (await novels.saveTermRule(prisma, projectId, id, input)).id }));
}
export async function deleteTermRuleAction(id: string) {
  return run(() => novels.deleteTermRule(prisma, id));
}
export async function deleteWorldAction(id: string) {
  return run(() => novels.deleteWorld(prisma, id));
}
export async function savePlotAction(projectId: string, id: string | null, input: PlotInput) {
  return run(async () => ({ id: (id ? await novels.updatePlot(prisma, id, input) : await novels.createPlot(prisma, projectId, input)).id }));
}
export async function deletePlotAction(id: string) {
  return run(() => novels.deletePlot(prisma, id));
}
export async function saveChapterAction(projectId: string, id: string | null, input: ChapterInput) {
  return run(async () => ({ id: (id ? await novels.updateChapter(prisma, id, input) : await novels.createChapter(prisma, projectId, input)).id }));
}
export async function deleteChapterAction(id: string) {
  return run(() => novels.deleteChapter(prisma, id));
}
export async function saveSceneAction(chapterId: string, id: string | null, input: SceneInput) {
  return run(async () => ({ id: (id ? await novels.updateScene(prisma, id, input) : await novels.createScene(prisma, chapterId, input)).id }));
}
/**
 * 執筆画面の自動保存。数秒ごとに呼ばれるので、アプリ全体ではなく、このシーンの執筆画面と作品の画面だけを無効化する
 * （画面は30秒間再利用されるため、前後のシーンから戻ったときに古い本文・文字数を表示しないように）。
 */
export async function saveSceneContentAction(id: string, content: string, baseUpdatedAt: string | null, force = false, copied = 0): Promise<ActionResult<writing.SaveSceneResult>> {
  try {
    const data = await writing.saveSceneContent(prisma, id, { content, baseUpdatedAt, force, copied: Number(copied) || 0 });
    if (data.ok) {
      revalidatePath(`/write/${id}`);
      // 目次の文字数（作品トップ・章・シーン）
      revalidatePath("/creative/projects", "layout");
    }
    return { ok: true, data };
  } catch (e) {
    return toUserError(e);
  }
}
/* ---------------- 本文の版（執筆画面の中だけで使うので、画面は作り直さない） ---------------- */
async function quiet<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return toUserError(e);
  }
}
/** 執筆画面の「参考フレーズ」。書いている画面を作り直さないよう、画面の更新はしない */
export async function panelQuotesAction(sceneId: string, query: { scope: quotePanel.PanelScope; kind?: string; q?: string; page?: number }) {
  return quiet(() => quotePanel.panelQuotes(prisma, sceneId, { ...query, q: query.q?.slice(0, 100) }));
}
export async function linkSceneQuoteAction(sceneId: string, quoteId: string, purpose: string | null = null) {
  return quiet(async () => void (await creative.createLink(prisma, { source: { kind: "quote", id: quoteId }, target: { kind: "scene", id: sceneId }, purpose })));
}
export async function unlinkSceneQuoteAction(sceneId: string, quoteId: string) {
  return quiet(() => quotePanel.unlinkSceneQuote(prisma, sceneId, quoteId));
}
export async function similarQuotesAction(content: string) {
  // 見つけた位置を画面で選ぶので、前後の空白を落とすなどの整形はしない
  return quiet(() => quotePanel.similarQuotes(prisma, content.slice(0, 200000)));
}
/** しおりを置く。執筆画面を作り直さないよう、画面の更新はしない（目次は開くたびに読み直す） */
export async function setBookmarkAction(sceneId: string, pos: number, anchor: string) {
  return quiet(async () => {
    await bookmark.setBookmark(prisma, sceneId, pos, anchor);
    return bookmark.projectBookmarkOfScene(prisma, sceneId);
  });
}
export async function clearBookmarkAction(projectId: string) {
  return quiet(async () => void (await bookmark.clearBookmark(prisma, projectId)));
}
export async function saveSnapshotAction(sceneId: string, label: string | null) {
  return quiet(async () => ({ id: (await writing.saveSnapshot(prisma, sceneId, label)).id }));
}
/** 版に戻す前に、今の本文（保存済み）を残す */
export async function keepBeforeRestoreAction(sceneId: string, content: string) {
  return quiet(async () => {
    if (content.trim()) await writing.addSnapshot(prisma, sceneId, content, "restore", "戻す前の本文");
  });
}
export async function listSnapshotsAction(sceneId: string) {
  return quiet(async () => (await writing.listSnapshots(prisma, sceneId)).map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })));
}
export async function getSnapshotAction(id: string) {
  return quiet(async () => {
    const s = await writing.getSnapshot(prisma, id);
    return { ...s, createdAt: s.createdAt.toISOString() };
  });
}
export async function deleteSnapshotAction(id: string) {
  return quiet(() => writing.deleteSnapshot(prisma, id));
}
/** ページの形（40字×40行など）をこの端末に覚える。cookie を変えると、ほかの画面の古い表示も捨てられる */
export async function setPageFormatAction(format: string) {
  (await cookies()).set(PAGE_FORMAT_COOKIE, parsePageFormat(format), { path: "/", sameSite: "lax", maxAge: 365 * 86400 });
}
/**
 * 章・シーンのプロット（5W1H と人物の感情）の自動保存。
 * ここでは画面を更新しない（入力中に画面が更新されると、保存前の入力が消えることがあるため）。
 * ほかの画面の表示は、編集画面を離れるときに PlanEditor が更新する。
 */
export async function savePlanAction(target: plan.PlanTarget, input: { summary?: string | null; plan: PlanInput }): Promise<ActionResult<{ updatedAt: string }>> {
  try {
    const r = await plan.savePlan(prisma, target, input);
    return { ok: true, data: { updatedAt: r.updatedAt } };
  } catch (e) {
    return toUserError(e);
  }
}

/* ---------------- プロットのマップ：シーン同士のつながり ---------------- */
export async function linkScenesAction(input: sceneMap.SceneLinkInput) {
  return run(async () => {
    const l = await sceneMap.linkScenes(prisma, input);
    return { id: l.id };
  });
}
export async function unlinkScenesAction(id: string) {
  return run(async () => {
    await sceneMap.unlinkScenes(prisma, id);
  });
}

/** 作中の時系列の並べ替え（ids：作品のシーンすべてを作中の順に。null で本文の順に戻す） */
export async function setStoryOrderAction(projectId: string, ids: string[] | null) {
  return run(() => storyTimeline.setStoryOrder(prisma, projectId, ids));
}

export async function setSceneStatusAction(id: string, status: string) {
  return run(async () => {
    const s = await writing.setSceneStatus(prisma, id, status);
    return { updatedAt: s.updatedAt.toISOString() };
  });
}
export async function deleteSceneAction(id: string) {
  return run(() => novels.deleteScene(prisma, id));
}
export async function moveItemAction(kind: "character" | "plot" | "chapter" | "scene", id: string, direction: -1 | 1) {
  return run(() => novels.moveItem(prisma, kind, id, direction === -1 ? -1 : 1));
}

/* ---------------- プロットの取り込み（Excel・CSV） ---------------- */

async function plotFile(form: FormData) {
  const f = form.get("file");
  if (!(f instanceof File)) throw new AppError("ファイルを選んでください", "VALIDATION");
  return { buf: Buffer.from(await f.arrayBuffer()), name: f.name };
}
/** 取り込む前の確認：保存せずに、何件作る・更新するか と 誤り を返す */
export async function previewPlotFileAction(projectId: string, form: FormData) {
  try {
    return { ok: true as const, data: await plotSheet.importPlotFile(prisma, projectId, await plotFile(form), { dryRun: true }) };
  } catch (e) {
    return toUserError(e);
  }
}
/** 取り込む（誤りがあれば保存しない） */
export async function importPlotFileAction(projectId: string, form: FormData) {
  return run(async () => plotSheet.importPlotFile(prisma, projectId, await plotFile(form)));
}
/* ---------------- 人物の取り込み（Excel・CSV） ---------------- */
export async function previewCharacterFileAction(projectId: string, form: FormData) {
  try {
    return { ok: true as const, data: await characterSheet.importCharacterFile(prisma, projectId, await plotFile(form), { dryRun: true }) };
  } catch (e) {
    return toUserError(e);
  }
}
export async function importCharacterFileAction(projectId: string, form: FormData) {
  return run(async () => characterSheet.importCharacterFile(prisma, projectId, await plotFile(form)));
}
