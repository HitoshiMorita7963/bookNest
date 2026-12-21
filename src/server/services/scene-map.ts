/**
 * SceneMapService：プロットのマップ（シーン同士のつながり）
 * - 本文の順番どおりのつながり（一本の糸）は、章・シーンの順番から作る（保存しない）
 * - 作者が足したつながり（伏線→回収・原因→結果 など）は SceneLink に保存する
 */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { countChars } from "@/lib/manuscript";
import { parsePlan } from "@/lib/plan";
import { SCENE_LINK_KINDS, type SceneLinkKind } from "@/lib/scene-links";

export { SCENE_LINK_KINDS, SCENE_LINK_LABEL, type SceneLinkKind } from "@/lib/scene-links";

export const sceneLinkInputSchema = z.object({
  fromId: z.string().min(1).max(50),
  toId: z.string().min(1).max(50),
  kind: z.enum(SCENE_LINK_KINDS).default("その他"),
  note: z.string().max(200).default("").transform((v) => v.trim() || null),
});
export type SceneLinkInput = z.input<typeof sceneLinkInputSchema>;

export interface SceneMapNode {
  id: string;
  title: string;
  status: string;
  chapterId: string;
  chapterTitle: string;
  chapterIndex: number;
  /** 本文の順番（0から） */
  order: number;
  summary: string;
  chars: number;
  /** 登場する人物の名前（プロットの「誰が」） */
  who: string[];
}
export interface SceneMapLink {
  id: string;
  fromId: string;
  toId: string;
  kind: SceneLinkKind;
  note: string | null;
}

export async function sceneMap(db: Db, projectId: string): Promise<{ chapters: { id: string; title: string }[]; nodes: SceneMapNode[]; links: SceneMapLink[] }> {
  const ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];
  const [chapters, characters, links] = await Promise.all([
    db.chapter.findMany({
      where: { projectId },
      orderBy: ORDER,
      select: { id: true, title: true, scenes: { orderBy: ORDER, select: { id: true, title: true, status: true, summary: true, content: true, plan: true } } },
    }),
    db.character.findMany({ where: { projectId }, select: { id: true, name: true } }),
    db.sceneLink.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, select: { id: true, fromId: true, toId: true, kind: true, note: true } }),
  ]);
  const names = new Map(characters.map((c) => [c.id, c.name]));
  let order = 0;
  const nodes = chapters.flatMap((c, ci) =>
    c.scenes.map((s) => {
      const plan = parsePlan(s.plan);
      return {
        id: s.id,
        title: s.title,
        status: s.status,
        chapterId: c.id,
        chapterTitle: c.title,
        chapterIndex: ci,
        order: order++,
        summary: s.summary ?? "",
        chars: countChars(s.content ?? ""),
        who: [...plan.who.characterIds.map((id) => names.get(id)).filter((n): n is string => !!n), ...(plan.who.others ? [plan.who.others] : [])],
      };
    }),
  );
  const kindOf = (k: string): SceneLinkKind => ((SCENE_LINK_KINDS as readonly string[]).includes(k) ? (k as SceneLinkKind) : "その他");
  return { chapters: chapters.map((c) => ({ id: c.id, title: c.title })), nodes, links: links.map((l) => ({ ...l, kind: kindOf(l.kind) })) };
}

/**
 * つながりを保存する。向きか種類が違えば別のつながり、向きも種類も同じならメモを書き換える
 * （upsert だと、DB の索引を取り替える前後のどちらかで必ず失敗するため、探してから保存する）
 */
export async function saveSceneLink(db: Db | Prisma.TransactionClient, link: { projectId: string; fromId: string; toId: string; kind: SceneLinkKind; note: string | null }) {
  const same = await db.sceneLink.findFirst({ where: { fromId: link.fromId, toId: link.toId, kind: link.kind }, select: { id: true } });
  return same ? db.sceneLink.update({ where: { id: same.id }, data: { note: link.note } }) : db.sceneLink.create({ data: link });
}

/** つながりを足す。向きか種類が違えば、同じ2つのシーンの間にも何本でも足せる */
export async function linkScenes(db: Db, input: SceneLinkInput) {
  const data = sceneLinkInputSchema.parse(input);
  if (data.fromId === data.toId) throw new AppError("同じシーンどうしはつなげられません");
  const scenes = await db.scene.findMany({ where: { id: { in: [data.fromId, data.toId] } }, select: { id: true, chapter: { select: { projectId: true } } } });
  if (scenes.length !== 2) throw new NotFoundError("シーン");
  const projectId = scenes[0].chapter.projectId;
  if (scenes[1].chapter.projectId !== projectId) throw new AppError("別の作品のシーンとはつなげられません");
  return saveSceneLink(db, { projectId, fromId: data.fromId, toId: data.toId, kind: data.kind, note: data.note });
}

export async function unlinkScenes(db: Db, id: string) {
  const l = await db.sceneLink.findUnique({ where: { id }, select: { id: true, projectId: true } });
  if (!l) throw new NotFoundError("つながり");
  await db.sceneLink.delete({ where: { id } });
  return l;
}

/* ---------------- 伏線の一覧 ---------------- */

export type ThreadState = "done" | "waiting" | "unwritten" | "reversed";
export const THREAD_STATE_LABEL: Record<ThreadState, string> = { done: "回収済み", waiting: "回収待ち", unwritten: "未執筆", reversed: "順番が逆" };
export interface ForeshadowThread {
  id: string;
  note: string | null;
  from: SceneMapNode;
  to: SceneMapNode;
  state: ThreadState;
}

/**
 * マップの「伏線」のつながりを、伏線のシーンの本文の順に並べる。
 * 状態：回収のシーンが前にある → 順番が逆／伏線のシーンが未執筆 → 未執筆／回収のシーンが未執筆 → 回収待ち／両方書いた → 回収済み
 */
export function foreshadowThreads(map: { nodes: SceneMapNode[]; links: SceneMapLink[] }): ForeshadowThread[] {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  return map.links
    .filter((l) => l.kind === "伏線")
    .flatMap((l) => {
      const from = byId.get(l.fromId);
      const to = byId.get(l.toId);
      if (!from || !to) return [];
      const state: ThreadState = to.order < from.order ? "reversed" : !from.chars ? "unwritten" : !to.chars ? "waiting" : "done";
      return [{ id: l.id, note: l.note, from, to, state }];
    })
    .sort((a, b) => a.from.order - b.from.order || a.to.order - b.to.order);
}
