import type { Db } from "@/lib/db";
import { goalInputSchema } from "@/lib/validators";
import { AppError, DuplicateError } from "@/lib/errors";
import { GOAL_TARGET_MAX, PAGES_PER_BOOK, YEARLY_GOAL_TYPES, type GoalType } from "@/lib/constants";
import { pagesInRange } from "./stats";
import { asJst } from "@/lib/jst";
import { writtenChars, type WrittenChars } from "./writing-day";

export async function createGoal(db: Db, input: unknown) {
  const data = goalInputSchema.parse(input);
  const month = data.type === "MONTHLY_BOOKS" ? (data.month ?? new Date().getMonth() + 1) : null;
  const genre = data.type === "GENRE_BOOKS" ? data.genre : null;
  if (data.type === "GENRE_BOOKS" && !genre) throw new AppError("ジャンルを入力してください", "VALIDATION");
  const dup = await db.readingGoal.findFirst({ where: { type: data.type, year: data.year, month, genre } });
  if (dup) throw new DuplicateError("同じ目標が既に設定されています");
  return db.readingGoal.create({ data: { type: data.type, year: data.year, month, genre, target: data.target } });
}

export async function updateGoalTarget(db: Db, id: string, target: number) {
  if (!Number.isInteger(target) || target < 1 || target > GOAL_TARGET_MAX) throw new AppError("目標値は1以上の整数で入力してください", "VALIDATION");
  return db.readingGoal.update({ where: { id }, data: { target } });
}

export async function deleteGoal(db: Db, id: string) {
  await db.readingGoal.delete({ where: { id } });
}

export interface GoalProgress {
  current: number;
  /** 年間ページ数：ページ数が未登録で、1冊350ページとして数えた読了の数 */
  estimatedBooks?: number;
  /** 年間執筆字数：今月・今日の分 */
  written?: WrittenChars;
}

export async function goalProgress(db: Db, goal: { type: string; year: number; month: number | null; genre: string | null }): Promise<GoalProgress> {
  const type = goal.type as GoalType;
  if (type === "YEARLY_CHARS") {
    const written = await writtenChars(db, goal.year);
    return { current: written.year, written };
  }
  const from = asJst(new Date(goal.year, type === "MONTHLY_BOOKS" ? (goal.month ?? 1) - 1 : 0, 1));
  const to = asJst(type === "MONTHLY_BOOKS" ? new Date(goal.year, goal.month ?? 1, 1) : new Date(goal.year + 1, 0, 1));
  const completed = { status: "COMPLETED", finishedAt: { gte: from, lt: to } };
  if (type === "YEARLY_PAGES") {
    const [current, estimatedBooks] = await Promise.all([
      pagesInRange(db, from, new Date(to.getTime() - 1), PAGES_PER_BOOK),
      db.readingRecord.count({ where: { ...completed, book: { OR: [{ pageCount: null }, { pageCount: 0 }] } } }),
    ]);
    return { current, estimatedBooks };
  }
  return { current: await db.readingRecord.count({ where: { ...completed, ...(type === "GENRE_BOOKS" && goal.genre ? { book: { genre: goal.genre } } : {}) } }) };
}

export async function listGoalsWithProgress(db: Db, year?: number) {
  const goals = await db.readingGoal.findMany({
    where: year ? { year } : {},
    orderBy: [{ year: "desc" }, { type: "asc" }, { month: "asc" }],
  });
  const now = new Date();
  return Promise.all(
    goals.map(async (g) => {
      const progress = await goalProgress(db, g);
      // 期待ペース：経過割合に対する目標値
      const start = new Date(g.year, g.type === "MONTHLY_BOOKS" ? (g.month ?? 1) - 1 : 0, 1);
      const end = g.type === "MONTHLY_BOOKS" ? new Date(g.year, g.month ?? 1, 1) : new Date(g.year + 1, 0, 1);
      const ratio = Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime())));
      return { ...g, ...progress, expected: Math.round(g.target * ratio), elapsedRatio: ratio };
    }),
  );
}

/** ホーム用：その年の年間目標（冊数・ページ数・執筆字数の順） */
export async function getYearlyGoals(db: Db, year = new Date().getFullYear()) {
  const goals = await db.readingGoal.findMany({ where: { type: { in: [...YEARLY_GOAL_TYPES] }, year } });
  goals.sort((a, b) => YEARLY_GOAL_TYPES.indexOf(a.type as never) - YEARLY_GOAL_TYPES.indexOf(b.type as never));
  return Promise.all(goals.map(async (g) => ({ ...g, ...(await goalProgress(db, g)) })));
}
