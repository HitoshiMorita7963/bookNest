import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { addMonths, getStatsView, parseStatsView } from "@/server/services/stats-view";

beforeEach(resetDb);

describe("choosing the month or year of the statistics", () => {
  it("reads the URL, and falls back to now for broken or future values", () => {
    const at = (sp: Parameters<typeof parseStatsView>[0]) => {
      const v = parseStatsView(sp, "2027-01-02");
      return `${v.unit}:${v.key}`;
    };
    expect(at({})).toBe("year:2027");
    expect(at({ period: "month" })).toBe("month:2027-01");
    expect(at({ period: "all" })).toBe("all:");
    expect(at({ month: "2026-12" })).toBe("month:2026-12");
    expect(at({ year: "2025" })).toBe("year:2025");
    for (const month of ["2027-02", "2026-13", "2026-1", "x"]) expect(at({ month })).toBe("month:2027-01");
    for (const year of ["2028", "26", "x"]) expect(at({ year })).toBe("year:2027");
  });

  it("moves across years", () => {
    expect([addMonths("2027-01", -1), addMonths("2026-12", 1), addMonths("2027-01", -11), addMonths("2026-05", 3)]).toEqual(["2026-12", "2027-01", "2026-02", "2026-08"]);
  });

  it("shows a past month by day, a past year by month, and compares with the one before", async () => {
    const book = (title: string, day: string, pageCount: number, rating: number) =>
      db.book.create({ data: { title, pageCount, genre: "小説", status: "COMPLETED", records: { create: { status: "COMPLETED", finishedAt: new Date(day), rating } } } });
    await book("秋", "2025-11-30", 100, 3);
    await book("冬の一", "2026-02-01", 200, 4);
    await book("冬の二", "2026-02-28", 300, 5);
    await book("春", "2026-03-01", 400, 2);
    const now = new Date("2027-01-02T12:00:00+09:00");

    const feb = await getStatsView(db, { unit: "month", key: "2026-02" }, now);
    expect(feb.summary).toMatchObject({ books: 2, pagesRead: 500, avgRating: 4.5 });
    expect(feb.buckets).toHaveLength(28);
    expect(feb.buckets.filter((b) => b.books).map((b) => [b.key, b.pages])).toEqual([["2026-02-01", 200], ["2026-02-28", 300]]);
    expect(feb.books.map((b) => b.title)).toEqual(["冬の二", "冬の一"]);
    expect([feb.prev?.summary.books, feb.yearSummary.books, feb.isCurrent]).toEqual([0, 3, false]);
    expect(feb.nav).toEqual({ prev: "2026-01", next: "2026-03" });

    const y26 = await getStatsView(db, { unit: "year", key: "2026" }, now);
    expect([y26.summary.books, y26.prev?.summary.books, y26.booksPerMonth]).toEqual([3, 1, 0.25]);
    expect(y26.buckets.map((b) => b.books)).toEqual([0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(y26.nav).toEqual({ prev: "2025", next: "2027" });

    // 記録のいちばん古い月・年より前と、今月・今年より先へは進めない
    expect((await getStatsView(db, { unit: "month", key: "2025-11" }, now)).nav.prev).toBeNull();
    expect((await getStatsView(db, { unit: "year", key: "2027" }, now)).nav).toEqual({ prev: "2026", next: null });
    expect((await getStatsView(db, { unit: "all", key: "" }, now)).buckets.map((b) => [b.key, b.books])).toEqual([["2025", 1], ["2026", 3], ["2027", 0]]);
  });
});
