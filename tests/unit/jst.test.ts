import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { endOfToday } from "@/lib/jst";
import { getStatsPageData, getSummary } from "@/server/services/stats";
import { analyzeTrends } from "@/server/services/insights";

const TZ = process.env.TZ;
beforeEach(resetDb);
afterEach(() => {
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

// 本番（Vercel）の時計は世界標準時、手元は日本時間。どちらでも同じ結果になること
describe.each(["UTC", "Asia/Tokyo"])("today's completions before 9 a.m. in Japan (%s)", (tz) => {
  it("counts a book finished today, but not one dated tomorrow", async () => {
    process.env.TZ = tz;
    expect(new Date(2027, 0, 1).getTimezoneOffset()).toBe(tz === "UTC" ? 0 : -540);
    for (const [title, day] of [["今日", "2027-02-01"], ["明日", "2027-02-02"], ["先月", "2027-01-31"]]) {
      // 読了日は日付だけで入力するので、世界標準時の0時で保存される
      await db.book.create({ data: { title, pageCount: 300, status: "COMPLETED", records: { create: { status: "COMPLETED", finishedAt: new Date(day) } } } });
    }
    // 月の初めの午前1時と、夜11時
    for (const t of ["2027-02-01T01:00:00+09:00", "2027-02-01T23:00:00+09:00"]) {
      const today = endOfToday(new Date(t));
      expect([today.getFullYear(), today.getMonth() + 1, today.getDate()]).toEqual([2027, 2, 1]);
      expect(await getSummary(db, "month", today)).toMatchObject({ books: 1, pagesRead: 300 });
      const s = await getStatsPageData(db, "month", today);
      expect([s.summary.books, s.yearSummary.books, s.monthly.at(-1)?.books]).toEqual([1, 2, 1]);
      expect((await analyzeTrends(db, "all", today)).total).toBe(2);
    }
  });
});
