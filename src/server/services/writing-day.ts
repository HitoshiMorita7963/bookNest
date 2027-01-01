/**
 * 書いた字数（日ごと）。シーンの本文が保存されるたびに、増えた字数・減った字数を足していく。
 * 1日に書いた字数は「増えた − 減った」。削っただけの日は 0 とし、ほかの日に書いた分からは引かない
 * （推敲で削っても年間の字数が減らないように。同じ日に本文を別のシーンへ移しても、二重には数えない）
 */
import type { Db } from "@/lib/db";
import { countChars } from "@/lib/manuscript";

/** 日本時間の日付（YYYY-MM-DD）。サーバーの時刻は UTC のことがあるため */
export function jstDay(d: Date): string {
  return new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 本文の変更を、その日の字数に足す。記録できなくても、本文の保存は失敗させない */
export async function logWriting(db: Db, before: string | null | undefined, after: string | null | undefined, now = new Date()) {
  const diff = countChars(after ?? "") - countChars(before ?? "");
  if (!diff) return;
  const added = Math.max(0, diff);
  const removed = Math.max(0, -diff);
  const id = jstDay(now);
  try {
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
  const sum = (prefix: string) => rows.filter((r) => r.id.startsWith(prefix)).reduce((n, r) => n + Math.max(0, r.added - r.removed), 0);
  return { year: sum(`${year}-`), month: sum(today.slice(0, 7)), today: sum(today) };
}
