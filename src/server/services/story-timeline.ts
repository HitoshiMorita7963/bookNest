/**
 * 作中の時系列：シーンを作中の時間の順に並べる（本文の順とは別）。
 * 順番はシーンのプロット（JSON）の storyOrder に置く。並べ替えていないシーンは、本文で直前にあるシーンのすぐ後に置く
 */
import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { countChars } from "@/lib/manuscript";
import { isEmptyPlan, parsePlan } from "@/lib/plan";

const ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];

export interface TimelineScene {
  id: string;
  title: string;
  chapterTitle: string;
  /** 本文の順番（0から） */
  textOrder: number;
  /** 「いつ」 */
  when: string;
  chars: number;
  /** 本文の順と入れ替わっているシーン（回想・挿話など） */
  moved: boolean;
}
export interface TimeJump {
  from: TimelineScene;
  to: TimelineScene;
}

/** 作中の順に並べる（storyOrder のあるシーンをその順に、ないシーンは本文で直前のシーンの後ろに） */
export function storyOrderOf<T extends { textOrder: number; storyOrder: number | null }>(scenes: T[]): T[] {
  const byText = [...scenes].sort((a, b) => a.textOrder - b.textOrder);
  const list = byText.filter((s) => s.storyOrder != null).sort((a, b) => a.storyOrder! - b.storyOrder! || a.textOrder - b.textOrder);
  byText.forEach((s, i) => {
    if (s.storyOrder != null) return;
    const prev = i > 0 ? byText[i - 1] : null;
    list.splice(prev ? list.indexOf(prev) + 1 : 0, 0, s);
  });
  return list;
}

/** 作中の順のうち、本文の順のまま残せる最長の並び（最長増加部分列）に入らないもの＝入れ替わったシーン */
export function movedIds<T extends { id: string; textOrder: number }>(story: T[]): Set<string> {
  const n = story.length;
  const len = new Array<number>(n).fill(1);
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (story[j].textOrder < story[i].textOrder && len[j] + 1 > len[i]) {
        len[i] = len[j] + 1;
        prev[i] = j;
      }
  const keep = new Set<string>();
  let k = n ? len.indexOf(Math.max(...len)) : -1;
  while (k >= 0) {
    keep.add(story[k].id);
    k = prev[k];
  }
  return new Set(story.filter((s) => !keep.has(s.id)).map((s) => s.id));
}

export async function storyTimeline(db: Db, projectId: string): Promise<{ scenes: TimelineScene[]; jumps: TimeJump[]; custom: boolean }> {
  const chapters = await db.chapter.findMany({
    where: { projectId },
    orderBy: ORDER,
    select: { title: true, scenes: { orderBy: ORDER, select: { id: true, title: true, content: true, plan: true } } },
  });
  let i = 0;
  const all = chapters.flatMap((c) =>
    c.scenes.map((s) => {
      const plan = parsePlan(s.plan);
      return { id: s.id, title: s.title, chapterTitle: c.title, textOrder: i++, when: plan.when, chars: countChars(s.content ?? ""), storyOrder: plan.storyOrder };
    }),
  );
  const story = storyOrderOf(all);
  const moved = movedIds(story);
  const scenes = story.map((s) => ({ id: s.id, title: s.title, chapterTitle: s.chapterTitle, textOrder: s.textOrder, when: s.when, chars: s.chars, moved: moved.has(s.id) }));
  // 本文の順に読んで、作中の時間が前に戻るところ
  const rank = new Map(scenes.map((s, k) => [s.id, k]));
  const byText = [...scenes].sort((a, b) => a.textOrder - b.textOrder);
  const jumps = byText.slice(1).flatMap((s, k) => (rank.get(s.id)! < rank.get(byText[k].id)! ? [{ from: byText[k], to: s }] : []));
  return { scenes, jumps, custom: all.some((s) => s.storyOrder != null) };
}

/** 作中の順番を保存する（ids は作品のシーンすべてを作中の順に）。null なら本文の順に戻す */
export async function setStoryOrder(db: Db, projectId: string, ids: string[] | null) {
  const scenes = await db.scene.findMany({ where: { chapter: { projectId } }, select: { id: true, plan: true } });
  if (ids) {
    const known = new Set(scenes.map((s) => s.id));
    if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) throw new AppError("シーンが変わっています。画面を開き直してください", "VALIDATION");
  }
  const order = new Map((ids ?? []).map((id, k) => [id, k]));
  await db.$transaction(
    scenes.map((s) => {
      const plan = parsePlan(s.plan);
      plan.storyOrder = order.get(s.id) ?? null;
      return db.scene.update({ where: { id: s.id }, data: { plan: isEmptyPlan(plan) ? null : JSON.stringify(plan) } });
    }),
  );
}
