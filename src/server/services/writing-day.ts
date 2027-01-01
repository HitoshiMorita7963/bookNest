/**
 * 書いた字数（日ごと）。シーンの本文が保存されるたびに、前の本文と比べて新しく書いた字を数えて足していく。
 * 削った字は引かない（推敲で書き直した分も「書いた字数」にするため）。削った字数も removed に残しておく。
 */
import type { Db } from "@/lib/db";
import { jstDay } from "@/lib/jst";
import { plainLine } from "@/lib/manuscript";
import { diffText } from "@/lib/text-diff";

/** 数える字だけにする：ルビなどの記法と空白を除き、段落の区切りは残す */
function countable(content: string): string {
  return content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => plainLine(l).replace(/\s/g, ""))
    .filter(Boolean)
    .join("\n");
}
const len = (s: string) => [...s.replace(/\n/g, "")].length;
/** diffText が字ごとの比較をあきらめる大きさ（消した字数 × 足した字数） */
const TOO_BIG = 4_000_000;

/** before → after で、新しく書いた字数と削った字数。空白とルビは数えない */
export function writtenDiff(before: string, after: string): { added: number; removed: number } {
  const parts = diffText(countable(before), countable(after));
  let added = 0;
  let removed = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = parts[i + 1];
    if (p.op === "del" && next?.op === "add" && p.text.length * next.text.length > TOO_BIG) {
      // 一度に大きく変わり、どこを書いたのか比べきれないときは、字数の差だけを数える（多く数えすぎないように）
      const diff = len(next.text) - len(p.text);
      added += Math.max(0, diff);
      removed += Math.max(0, -diff);
      i++;
    } else if (p.op === "add") added += len(p.text);
    else if (p.op === "del") removed += len(p.text);
  }
  return { added, removed };
}

/** 本文の変更を、その日の字数に足す。記録できなくても、本文の保存は失敗させない */
export async function logWriting(db: Db, before: string | null | undefined, after: string | null | undefined, now = new Date()) {
  try {
    const { added, removed } = writtenDiff(before ?? "", after ?? "");
    if (!added && !removed) return;
    const id = jstDay(now);
    await db.writingDay.upsert({ where: { id }, create: { id, added, removed }, update: { added: { increment: added }, removed: { increment: removed } } });
  } catch (e) {
    console.error("書いた字数を記録できませんでした", e);
  }
}

export interface WrittenChars {
  year: number;
  month: number;
  today: number;
}

/** その年に書いた字数と、そのうち今月・今日の分 */
export async function writtenChars(db: Db, year: number, now = new Date()): Promise<WrittenChars> {
  const rows = await db.writingDay.findMany({ where: { id: { gte: `${year}-01-01`, lte: `${year}-12-31` } } });
  const today = jstDay(now);
  const sum = (prefix: string) => rows.filter((r) => r.id.startsWith(prefix)).reduce((n, r) => n + r.added, 0);
  return { year: sum(`${year}-`), month: sum(today.slice(0, 7)), today: sum(today) };
}

/** 統計用：期間（from 以降。YYYY-MM-DD、null なら全期間）に書いた字数・書いた日数と、月ごと（YYYY-MM）の字数 */
export async function writingStats(db: Db, from: string | null, months: string[]) {
  const rows = await db.writingDay.findMany({ where: { added: { gt: 0 } } });
  const inPeriod = rows.filter((r) => !from || r.id >= from);
  const byMonth = new Map<string, number>();
  for (const r of rows) byMonth.set(r.id.slice(0, 7), (byMonth.get(r.id.slice(0, 7)) ?? 0) + r.added);
  const chars = inPeriod.reduce((n, r) => n + r.added, 0);
  return { chars, days: inPeriod.length, perDay: inPeriod.length ? Math.round(chars / inPeriod.length) : 0, monthly: months.map((m) => byMonth.get(m) ?? 0) };
}
