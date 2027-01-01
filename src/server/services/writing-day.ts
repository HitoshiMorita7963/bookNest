/**
 * 書いた字数（日ごと）。シーンの本文が保存されるたびに、前の本文と比べて新しく書いた字を数えて足していく。
 * 貼り付けなど、自分で書いたのではない字は、執筆画面が数えて copied として送ってくるので除く。
 * 削った字は引かない（推敲で書き直した分も「書いた字数」にするため）。削った字数も removed に残しておく。
 */
import type { Db } from "@/lib/db";
import { jstDay } from "@/lib/jst";
import { writtenDiff } from "@/lib/written";

/** 本文の変更を、その日の字数に足す。copied は、増えた字のうち貼り付けなどの分。記録できなくても、本文の保存は失敗させない */
export async function logWriting(db: Db, before: string | null | undefined, after: string | null | undefined, now = new Date(), copied = 0) {
  try {
    const diff = writtenDiff(before ?? "", after ?? "");
    const added = Math.max(0, diff.added - copied);
    const removed = diff.removed;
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
