/**
 * 統計ページ用の集計。月・年・過去1年・全期間のどれかを選び、選んだ期間の内訳（日ごと・月ごと・年ごと）を出す。
 * 日付はすべて日本時間の YYYY-MM-DD の文字列で比べる（サーバーの時計は世界標準時なので）。
 * クラウド DB では問い合わせの回数が表示速度に響くため、全件をまとめて取り、あとはメモリ上で計算する。
 */
import type { Db } from "@/lib/db";
import { jstDay } from "@/lib/jst";
import { completedRecords, completionPages, sessionsIn, summarize } from "./stats";

export type StatsUnit = "month" | "year" | "last12" | "all";
export const STATS_UNIT_LABEL: Record<StatsUnit, string> = { month: "月", year: "年", last12: "過去1年", all: "全期間" };

/** key は月なら YYYY-MM、年なら YYYY。過去1年・全期間では使わない */
export interface StatsView {
  unit: StatsUnit;
  key: string;
}

/** YYYY-MM に n か月足す */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${String(Math.floor(i / 12)).padStart(4, "0")}-${String((i % 12) + 1).padStart(2, "0")}`;
}

function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** URL の ?month=2026-12 / ?year=2026 / ?period=… を読む。おかしな値と未来は、今月・今年にする */
export function parseStatsView(sp: { period?: string; month?: string; year?: string }, today = jstDay(new Date())): StatsView {
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  if (sp.month) return { unit: "month", key: /^[12]\d{3}-(0[1-9]|1[0-2])$/.test(sp.month) && sp.month < month ? sp.month : month };
  if (sp.year) return { unit: "year", key: /^[12]\d{3}$/.test(sp.year) && sp.year < year ? sp.year : year };
  if (sp.period === "month") return { unit: "month", key: month };
  if (sp.period === "last12" || sp.period === "all") return { unit: sp.period, key: "" };
  return { unit: "year", key: year };
}

export interface StatsBucket {
  /** 日（YYYY-MM-DD）・月（YYYY-MM）・年（YYYY） */
  key: string;
  label: string;
  books: number;
  pages: number;
  chars: number;
}

export async function getStatsView(db: Db, view: StatsView, now = new Date()) {
  const today = jstDay(now);
  const thisMonth = today.slice(0, 7);
  const thisYear = today.slice(0, 4);
  const end = new Date(`${today}T23:59:59.999+09:00`);
  const [records, sessions, writing] = await Promise.all([
    completedRecords(db, null, end),
    sessionsIn(db, null, end),
    db.writingDay.findMany({ where: { added: { gt: 0 }, id: { lte: today } }, select: { id: true, added: true } }),
  ]);
  // 進捗を記録せずに読了にした本のページ（読了日に計上。読書カレンダー・連続日数には含めない）
  const extra = await completionPages(db, records);

  const recordRows = records.map((r) => ({ day: jstDay(r.finishedAt!), row: r }));
  const sessionRows = sessions.map((s) => ({ day: jstDay(s.date), row: s }));
  const pageRows = [...sessionRows, ...extra.map((e) => ({ day: jstDay(e.date), row: e }))];

  const first = [...recordRows, ...sessionRows].map((r) => r.day).concat(writing.map((w) => w.id)).reduce((a, b) => (b < a ? b : a), today);

  /** lo 以上 hi 以下の日の集計 */
  const total = (lo: string, hi: string) => {
    const within = (day: string) => day >= lo && day <= hi;
    const w = writing.filter((r) => within(r.id));
    const chars = w.reduce((n, r) => n + r.added, 0);
    return {
      summary: summarize(
        recordRows.filter((r) => within(r.day)).map((r) => r.row),
        pageRows.filter((r) => within(r.day)).map((r) => r.row),
      ),
      readingDays: new Set(sessionRows.filter((r) => within(r.day)).map((r) => r.day)).size,
      writing: { chars, days: w.length, perDay: w.length ? Math.round(chars / w.length) : 0 },
    };
  };
  // 文字列で比べるので、月末は31日のままでよい
  const monthRange = (m: string) => [`${m}-01`, `${m}-31`] as const;
  const yearRange = (y: string) => [`${y}-01-01`, `${y}-12-31`] as const;

  // 期間と内訳の区切り
  let range: readonly [string, string];
  let prevRange: readonly [string, string] | null = null;
  let keys: { key: string; label: string }[];
  let nav: { prev: string | null; next: string | null } = { prev: null, next: null };
  if (view.unit === "month") {
    const prev = addMonths(view.key, -1);
    range = monthRange(view.key);
    prevRange = monthRange(prev);
    nav = { prev: prev >= first.slice(0, 7) ? prev : null, next: view.key < thisMonth ? addMonths(view.key, 1) : null };
    keys = Array.from({ length: daysInMonth(view.key) }, (_, i) => ({ key: `${view.key}-${String(i + 1).padStart(2, "0")}`, label: `${Number(view.key.slice(5))}/${i + 1}` }));
  } else if (view.unit === "year") {
    const prev = String(Number(view.key) - 1);
    range = yearRange(view.key);
    prevRange = yearRange(prev);
    nav = { prev: prev >= first.slice(0, 4) ? prev : null, next: view.key < thisYear ? String(Number(view.key) + 1) : null };
    keys = Array.from({ length: 12 }, (_, i) => ({ key: `${view.key}-${String(i + 1).padStart(2, "0")}`, label: `${i + 1}月` }));
  } else if (view.unit === "last12") {
    const from = addMonths(thisMonth, -11);
    range = [`${from}-01`, today];
    keys = Array.from({ length: 12 }, (_, i) => addMonths(from, i)).map((m) => ({ key: m, label: `${m.slice(2, 4)}/${Number(m.slice(5))}` }));
  } else {
    range = ["", today];
    const from = Number(first.slice(0, 4));
    keys = Array.from({ length: Number(thisYear) - from + 1 }, (_, i) => ({ key: String(from + i), label: String(from + i) }));
  }

  const buckets: StatsBucket[] = keys.map((k) => ({ ...k, books: 0, pages: 0, chars: 0 }));
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  const bucketOf = (day: string) => byKey.get(day.slice(0, keys[0].key.length));
  const add = (day: string, field: "books" | "pages" | "chars", n: number) => {
    const b = bucketOf(day);
    if (b) b[field] += n;
  };
  for (const r of recordRows) add(r.day, "books", 1);
  for (const r of pageRows) add(r.day, "pages", r.row.pagesRead);
  for (const w of writing) add(w.id, "chars", w.added);

  const current = total(range[0], range[1]);
  const inRange = recordRows.filter((r) => r.day >= range[0] && r.day <= range[1]);

  const genreMap = new Map<string, number>();
  for (const { row } of inRange) genreMap.set(row.book.genre ?? "未分類", (genreMap.get(row.book.genre ?? "未分類") ?? 0) + 1);
  const genres = [...genreMap.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const ratings = [5, 4, 3, 2, 1].map((r) => ({ rating: r, label: "★".repeat(r), count: inRange.filter((x) => x.row.rating === r).length }));

  // 読書カレンダー：年を選んだときはその年、ほかは過去1年
  const yearAgo = jstDay(new Date(now.getTime() - 364 * 86_400_000));
  const heat = view.unit === "year" ? { from: `${view.key}-01-01`, to: view.key === thisYear ? today : `${view.key}-12-31` } : { from: yearAgo, to: today };
  const activity: Record<string, { pages: number; minutes: number; sessions: number; books: number }> = {};
  for (const { day, row } of sessionRows) {
    if (day < heat.from || day > heat.to) continue;
    const v = (activity[day] ??= { pages: 0, minutes: 0, sessions: 0, books: 0 });
    v.pages += row.pagesRead;
    v.minutes += row.minutes ?? 0;
    v.sessions++;
  }

  // 連続読書日数。今日まだ読んでいなくても、昨日まで続いていれば継続
  const readDays = new Set(sessionRows.map((r) => r.day));
  const dayBefore = (n: number) => jstDay(new Date(now.getTime() - n * 86_400_000));
  let streak = 0;
  for (let i = readDays.has(today) ? 0 : 1; readDays.has(dayBefore(i)); i++) streak++;

  // 1か月あたりの読了冊数（記録を始める前と、まだ来ていない月は数えない）
  const activeMonths = view.unit === "year" ? keys.filter((k) => k.key >= first.slice(0, 7) && k.key <= thisMonth).length : 0;

  return {
    ...current,
    prev: prevRange ? total(prevRange[0], prevRange[1]) : null,
    /** 選んだ月を含む年（ほかは今年）の集計 */
    yearSummary: total(...yearRange(view.unit === "month" ? view.key.slice(0, 4) : thisYear)).summary,
    booksPerMonth: activeMonths ? current.summary.books / activeMonths : null,
    nav,
    /** 今日を含む期間か */
    isCurrent: range[1] >= today,
    buckets,
    /** 期間内に読了した本（新しい順） */
    books: inRange
      .sort((a, b) => b.day.localeCompare(a.day))
      .map(({ day, row }) => ({ recordId: row.id, id: row.book.id, title: row.book.title, rating: row.rating, day })),
    genres,
    ratings,
    heat: { ...heat, activity },
    streak,
  };
}
