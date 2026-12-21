/**
 * PlanService：章・シーンのプロット（5W1H と人物の感情）
 * 「何を（出来事）」は summary 列、それ以外は plan 列（JSON）に保存する。
 */
import type { Db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { countChars } from "@/lib/manuscript";
import { isEmptyPlan, parsePlan, planSchema, type Plan, type PlanInput } from "@/lib/plan";

export type PlanTarget = { kind: "chapter" | "scene"; id: string };

async function projectIdOf(db: Db, t: PlanTarget): Promise<string> {
  if (t.kind === "chapter") {
    const c = await db.chapter.findUnique({ where: { id: t.id }, select: { projectId: true } });
    if (!c) throw new NotFoundError("章");
    return c.projectId;
  }
  const s = await db.scene.findUnique({ where: { id: t.id }, select: { chapter: { select: { projectId: true } } } });
  if (!s) throw new NotFoundError("シーン");
  return s.chapter.projectId;
}

/**
 * 保存する。人物はその作品に登録されているものだけを残す（ほかの作品の人物・削除された人物は外す）。
 * summary を渡さなければ「何を」は変えない。
 */
export async function savePlan(db: Db, t: PlanTarget, input: { summary?: string | null; plan: PlanInput }) {
  const projectId = await projectIdOf(db, t);
  const plan = planSchema.parse(input.plan);
  // 作中の順番は「時系列」でだけ変える（5W1H の画面が古い値で上書きしないように、保存済みの値を使う）
  const cur = t.kind === "chapter" ? await db.chapter.findUnique({ where: { id: t.id }, select: { plan: true } }) : await db.scene.findUnique({ where: { id: t.id }, select: { plan: true } });
  plan.storyOrder = parsePlan(cur?.plan).storyOrder;
  const ids = new Set((await db.character.findMany({ where: { projectId }, select: { id: true } })).map((c) => c.id));
  plan.who.characterIds = [...new Set(plan.who.characterIds.filter((id) => ids.has(id)))];
  plan.emotions = plan.emotions
    .map((e) => (e.characterId && !ids.has(e.characterId) ? { ...e, characterId: null } : e))
    .filter((e) => e.characterId || e.name);
  const data = {
    plan: isEmptyPlan(plan) ? null : JSON.stringify(plan),
    ...(input.summary !== undefined ? { summary: input.summary?.trim().slice(0, 10000) || null } : {}),
  };
  const row = t.kind === "chapter" ? await db.chapter.update({ where: { id: t.id }, data }) : await db.scene.update({ where: { id: t.id }, data });
  return { updatedAt: row.updatedAt.toISOString(), projectId };
}

export interface PlanContext {
  projectId: string;
  characters: { id: string; name: string; role: string | null }[];
  /** 「どこで」の候補：世界観の項目名と、ほかの章・シーンで使った場所 */
  places: string[];
  /** 前のシーン（章）の終わりの感情。人物ID（登録していない人物は名前）→ 感情 */
  previousEmotions: Record<string, string[]>;
  /** 前のシーン（章）の名前（引き継いだことを表示する） */
  previousTitle: string | null;
}

const emotionKey = (e: { characterId?: string | null; name: string }) => e.characterId || `name:${e.name}`;

/** 各人物の最後の段階の感情 */
function lastEmotions(plan: Plan): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const e of plan.emotions) {
    const last = [...e.beats].reverse().find((b) => b.emotions.length);
    if (last) out[emotionKey(e)] = last.emotions;
  }
  return out;
}

export async function planContext(db: Db, t: PlanTarget): Promise<PlanContext> {
  const projectId = await projectIdOf(db, t);
  const [characters, world, chapters] = await Promise.all([
    db.character.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, role: true } }),
    db.worldSetting.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, select: { title: true } }),
    db.chapter.findMany({
      where: { projectId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, title: true, plan: true, scenes: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, plan: true } } },
    }),
  ]);
  const flat = t.kind === "chapter" ? chapters : chapters.flatMap((c) => c.scenes);
  const plans = flat.map((x) => ({ id: x.id, title: x.title, plan: parsePlan(x.plan) }));
  const i = plans.findIndex((x) => x.id === t.id);
  const prev = i > 0 ? plans[i - 1] : null;
  const usedPlaces = [...chapters.map((c) => parsePlan(c.plan).where), ...chapters.flatMap((c) => c.scenes.map((s) => parsePlan(s.plan).where))];
  const places = [...new Set([...world.map((w) => w.title), ...usedPlaces].map((p) => p.trim()).filter(Boolean))].slice(0, 60);
  return { projectId, characters, places, previousEmotions: prev ? lastEmotions(prev.plan) : {}, previousTitle: prev?.title ?? null };
}

/** AI（執筆の手伝い）に渡す説明。人物は名前にする */
export function planToText(plan: Plan, characters: { id: string; name: string }[]): string {
  const name = (id: string | null | undefined, fallback: string) => characters.find((c) => c.id === id)?.name ?? fallback;
  const who = [...plan.who.characterIds.map((id) => name(id, "")), plan.who.others].filter(Boolean).join("、");
  const lines = [
    plan.when && `いつ：${plan.when}`,
    plan.where && `どこで：${plan.where}`,
    who && `誰が：${who}`,
    plan.why && `なぜ：${plan.why}`,
    plan.how && `どのように：${plan.how}`,
  ].filter(Boolean) as string[];
  const emotions = plan.emotions
    .map((e) => {
      const steps = e.beats.filter((b) => b.emotions.length || b.note).map((b) => [b.emotions.join("・"), b.note && `（${b.note}）`].filter(Boolean).join(""));
      return steps.length ? `- ${name(e.characterId, e.name) || e.name}：${steps.join(" → ")}` : null;
    })
    .filter(Boolean);
  if (emotions.length) lines.push(`人物の感情の流れ：\n${emotions.join("\n")}`);
  return lines.join("\n");
}

/* ---------------- プロットタブ：作品の章・シーンを順番に並べて、まとめて見る・書く ---------------- */

export interface PlanBoardItem {
  kind: "chapter" | "scene";
  id: string;
  title: string;
  status?: string;
  /** シーンの本文の文字数 */
  chars?: number;
  summary: string;
  plan: Plan;
  context: PlanContext;
}
export interface PlanBoardChapter extends PlanBoardItem {
  scenes: PlanBoardItem[];
}

/** 作品の全部の章・シーンのプロット。前の章・シーンの感情の引き継ぎもここで計算する（1回の読み込みで済ませる） */
export async function planBoard(db: Db, projectId: string): Promise<{ characters: PlanContext["characters"]; chapters: PlanBoardChapter[] }> {
  const ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];
  const [characters, world, chapters] = await Promise.all([
    db.character.findMany({ where: { projectId }, orderBy: ORDER, select: { id: true, name: true, role: true } }),
    db.worldSetting.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, select: { title: true } }),
    db.chapter.findMany({
      where: { projectId },
      orderBy: ORDER,
      select: { id: true, title: true, summary: true, plan: true, scenes: { orderBy: ORDER, select: { id: true, title: true, status: true, summary: true, plan: true, content: true } } },
    }),
  ]);
  const parsed = chapters.map((c) => ({ ...c, p: parsePlan(c.plan), scenes: c.scenes.map((s) => ({ ...s, p: parsePlan(s.plan) })) }));
  const usedPlaces = parsed.flatMap((c) => [c.p.where, ...c.scenes.map((s) => s.p.where)]);
  const places = [...new Set([...world.map((w) => w.title), ...usedPlaces].map((p) => p.trim()).filter(Boolean))].slice(0, 60);
  const ctx = (prev: { title: string; p: Plan } | null): PlanContext => ({ projectId, characters, places, previousEmotions: prev ? lastEmotions(prev.p) : {}, previousTitle: prev?.title ?? null });

  let prevScene: { title: string; p: Plan } | null = null;
  const out = parsed.map((c, ci) => {
    const scenes = c.scenes.map((s) => {
      const item: PlanBoardItem = { kind: "scene", id: s.id, title: s.title, status: s.status, chars: countChars(s.content ?? ""), summary: s.summary ?? "", plan: s.p, context: ctx(prevScene) };
      prevScene = s;
      return item;
    });
    return { kind: "chapter" as const, id: c.id, title: c.title, summary: c.summary ?? "", plan: c.p, context: ctx(ci > 0 ? parsed[ci - 1] : null), scenes };
  });
  return { characters, chapters: out };
}
