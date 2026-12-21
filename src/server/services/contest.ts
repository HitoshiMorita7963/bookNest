/**
 * 応募先：作品ごとに登録した規定（原稿の形・枚数・字数・締切）と、今の本文が収まっているか。
 * 枚数は、応募先の「1行の字数」で本文を折り返した行数を「1ページの行数」で割って切り上げる（章題・シーンの間の空行は数えない概算）
 */
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { countChars, countLines } from "@/lib/manuscript";
import { contestInputSchema, type ContestInput } from "@/lib/validators";

const DAY = 86_400_000;
const JST = 9 * 3_600_000;
/** 日本時間の日付の通し番号 */
const jstDay = (d: Date) => Math.floor((d.getTime() + JST) / DAY);
/** 締切の日（YYYY-MM-DD）→ 日本時間のその日の終わり */
export const deadlineFromDate = (s: string) => (s ? new Date(`${s}T23:59:59+09:00`) : null);
/** 締切 → YYYY-MM-DD（日本時間） */
export const dateFromDeadline = (d: Date | null) => (d ? new Date(d.getTime() + JST).toISOString().slice(0, 10) : "");

export async function saveContest(db: Db, projectId: string, id: string | null, input: ContestInput) {
  const v = contestInputSchema.parse(input);
  const data = { ...v, deadline: deadlineFromDate(v.deadline), url: v.url || null, note: v.note || null };
  if (data.url && !/^https?:\/\//.test(data.url)) throw new AppError("URL は http:// か https:// で始めてください", "VALIDATION");
  if (id) return db.contest.update({ where: { id }, data });
  const p = await db.novelProject.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!p) throw new NotFoundError("作品");
  return db.contest.create({ data: { ...data, projectId } });
}
export async function deleteContest(db: Db, id: string) {
  await db.contest.deleteMany({ where: { id } });
}

export type FitState = "under" | "ok" | "over" | "none";
export interface ContestCheck {
  label: string;
  value: number;
  unit: string;
  min: number | null;
  max: number | null;
  state: FitState;
  /** 「あと12枚」「3,200字 超えています」など */
  message: string;
}
export interface ContestStatus {
  id: string;
  name: string;
  cols: number;
  rows: number;
  minPages: number | null;
  maxPages: number | null;
  minChars: number | null;
  maxChars: number | null;
  deadline: string;
  url: string | null;
  note: string | null;
  pages: number;
  chars: number;
  checks: ContestCheck[];
  /** すべての規定に収まっているか（規定がなければ none） */
  state: FitState;
  /** 締切までの日数（今日が締切なら0、過ぎていれば負）。締切がなければ null */
  daysLeft: number | null;
  /** 下限（なければ上限）に対する進み具合（0〜1） */
  progress: number | null;
}

/** 数が下限・上限に収まっているか */
export function fit(label: string, value: number, unit: string, min: number | null, max: number | null): ContestCheck {
  const f = (n: number) => `${n.toLocaleString()}${unit}`;
  if (min == null && max == null) return { label, value, unit, min, max, state: "none", message: "" };
  if (min != null && value < min) return { label, value, unit, min, max, state: "under", message: `あと${f(min - value)}` };
  if (max != null && value > max) return { label, value, unit, min, max, state: "over", message: `${f(value - max)} 超えています` };
  return { label, value, unit, min, max, state: "ok", message: "規定内" };
}

export function contestStatusOf(c: Omit<ContestStatus, "pages" | "chars" | "checks" | "state" | "daysLeft" | "progress" | "deadline"> & { deadline: Date | null }, contents: string[], now: Date): ContestStatus {
  const lines = contents.reduce((n, t) => n + countLines(t, c.cols), 0);
  const pages = Math.ceil(lines / c.rows);
  const chars = contents.reduce((n, t) => n + countChars(t), 0);
  const checks = [fit("枚数", pages, "枚", c.minPages, c.maxPages), fit("字数", chars, "字", c.minChars, c.maxChars)].filter((x) => x.state !== "none");
  const state: FitState = !checks.length ? "none" : checks.some((x) => x.state === "over") ? "over" : checks.some((x) => x.state === "under") ? "under" : "ok";
  const target = c.minPages ?? c.maxPages;
  const targetChars = c.minChars ?? c.maxChars;
  const progress = target ? Math.min(1, pages / target) : targetChars ? Math.min(1, chars / targetChars) : null;
  return { ...c, deadline: dateFromDeadline(c.deadline), pages, chars, checks, state, daysLeft: c.deadline ? jstDay(c.deadline) - jstDay(now) : null, progress };
}

/** 作品の応募先と、それぞれに今の本文が収まっているか（締切の近い順。締切なしは後ろ） */
export async function projectContests(db: Db, projectId: string, now = new Date()): Promise<ContestStatus[]> {
  const [contests, scenes] = await Promise.all([
    db.contest.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    db.scene.findMany({ where: { chapter: { projectId } }, select: { content: true } }),
  ]);
  const contents = scenes.map((s) => s.content ?? "");
  return contests
    .map((c) => contestStatusOf({ id: c.id, name: c.name, cols: c.cols, rows: c.rows, minPages: c.minPages, maxPages: c.maxPages, minChars: c.minChars, maxChars: c.maxChars, deadline: c.deadline, url: c.url, note: c.note }, contents, now))
    .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity));
}
