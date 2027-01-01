import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, resetDb } from "./helpers";
import { saveSceneContent } from "@/server/services/writing";
import { createScene, deleteScene, updateScene } from "@/server/services/novels";
import { jstDay } from "@/lib/jst";
import { logWriting, writtenChars } from "@/server/services/writing-day";
import { createGoal, getYearlyGoals } from "@/server/services/goals";

beforeEach(resetDb);

async function chapter() {
  const p = await db.novelProject.create({ data: { title: "作品" } });
  return db.chapter.create({ data: { projectId: p.id, title: "一" } });
}

describe("written characters", () => {
  it("uses the date in Japan", () => {
    expect(jstDay(new Date("2026-12-31T14:59:59Z"))).toBe("2026-12-31");
    expect(jstDay(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01-01");
  });

  it("counts what is saved, without spaces and ruby, and keeps it after the scene is deleted", async () => {
    const ch = await chapter();
    const s = await createScene(db, ch.id, { title: "a" });
    await saveSceneContent(db, s.id, { content: "　|灯台《とうだい》の夜。" }); // 5字
    await saveSceneContent(db, s.id, { content: "　|灯台《とうだい》の夜。" }); // 変更なし
    await saveSceneContent(db, s.id, { content: "　灯台の長い夜。" }); // +2
    await updateScene(db, s.id, { title: "改題" }); // 本文は変えない
    expect((await writtenChars(db, Number(jstDay(new Date()).slice(0, 4)))).today).toBe(7);
    await deleteScene(db, s.id);
    expect((await writtenChars(db, Number(jstDay(new Date()).slice(0, 4)))).today).toBe(7);
  });

  it("does not count a save refused by a conflict", async () => {
    const ch = await chapter();
    const s = await createScene(db, ch.id, { title: "a" });
    expect((await saveSceneContent(db, s.id, { content: "夜", baseUpdatedAt: s.updatedAt.toISOString() })).ok).toBe(true);
    expect((await saveSceneContent(db, s.id, { content: "古い画面の文章", baseUpdatedAt: "2020-01-01T00:00:00.000Z" })).ok).toBe(false);
    expect((await db.writingDay.findFirstOrThrow()).added).toBe(1);
  });

  it("subtracts cuts only within the same day, and only sums the given year", async () => {
    const at = (s: string) => new Date(`${s}T12:00:00+09:00`);
    await logWriting(db, "", "あ".repeat(50), at("2026-12-31"));
    await logWriting(db, "", "あ".repeat(100), at("2027-01-05"));
    await logWriting(db, "あ".repeat(30), "", at("2027-01-05"));
    await logWriting(db, "あ".repeat(500), "", at("2027-01-06")); // 削っただけの日
    await logWriting(db, "", "あ".repeat(10), at("2027-02-01"));
    expect(await writtenChars(db, 2027, at("2027-02-01"))).toEqual({ year: 80, month: 10, today: 10 });
    expect((await writtenChars(db, 2026, at("2027-02-01"))).year).toBe(50);
  });

  it("never makes saving fail", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { writingDay: { upsert: () => Promise.reject(new Error("no such table")) } } as unknown as typeof db;
    await expect(logWriting(broken, "", "夜")).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("lists yearly goals as books, pages and characters", async () => {
    await createGoal(db, { type: "YEARLY_CHARS", year: 2027, target: "2000000" });
    await createGoal(db, { type: "YEARLY_PAGES", year: 2027, target: 28000 });
    await createGoal(db, { type: "YEARLY_BOOKS", year: 2027, target: 80 });
    await createGoal(db, { type: "MONTHLY_BOOKS", year: 2027, month: 1, target: 10 });
    await logWriting(db, "", "あいう", new Date("2027-03-01T00:00:00Z"));
    expect((await getYearlyGoals(db, 2027)).map((g) => [g.type, g.current, g.target])).toEqual([
      ["YEARLY_BOOKS", 0, 80],
      ["YEARLY_PAGES", 0, 28000],
      ["YEARLY_CHARS", 3, 2000000],
    ]);
  });
});
