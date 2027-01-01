import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, resetDb } from "./helpers";
import { saveSceneContent } from "@/server/services/writing";
import { createScene, deleteScene, updateScene } from "@/server/services/novels";
import { jstDay } from "@/lib/jst";
import { isCopiedInput, writtenDiff } from "@/lib/written";
import { getStatsView } from "@/server/services/stats-view";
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

  it("does not subtract cuts, and only sums the given year", async () => {
    const at = (s: string) => new Date(`${s}T12:00:00+09:00`);
    await logWriting(db, "", "あ".repeat(50), at("2026-12-31"));
    await logWriting(db, "", "あ".repeat(100), at("2027-01-05"));
    await logWriting(db, "あ".repeat(30), "", at("2027-01-05"));
    await logWriting(db, "あ".repeat(500), "", at("2027-01-06")); // 削っただけの日
    await logWriting(db, "", "あ".repeat(10), at("2027-02-01"));
    expect(await writtenChars(db, 2027, at("2027-02-01"))).toEqual({ year: 110, month: 10, today: 10 });
    expect((await writtenChars(db, 2026, at("2027-02-01"))).year).toBe(50);
  });

  it("counts what was rewritten, not just how much longer the text got", () => {
    expect(writtenDiff("朝の港に船が着いた。", "朝の港に舟が着いた。")).toEqual({ added: 1, removed: 1 });
    expect(writtenDiff("一段落目。\n消す段落。\n三段落目。", "一段落目。\n三段落目。")).toEqual({ added: 0, removed: 5 });
    // ルビ・字下げ・空行だけの変更は数えない
    expect(writtenDiff("灯台の夜。\n朝。", "　|灯台《とうだい》の夜。\n\n　朝。")).toEqual({ added: 0, removed: 0 });
    // 比べきれないほど大きく変わったときは、字数の差だけ
    expect(writtenDiff("あ".repeat(3000), "い".repeat(3100))).toEqual({ added: 100, removed: 0 });
  });

  it("leaves out pasted text", async () => {
    const ch = await chapter();
    const s = await createScene(db, ch.id, { title: "a" });
    await saveSceneContent(db, s.id, { content: "朝の港。" + "写".repeat(100), copied: 100 });
    expect((await db.writingDay.findFirstOrThrow()).added).toBe(4);
    // 貼ってすぐ消したときなど、増えた字より多くても負にはしない
    await saveSceneContent(db, s.id, { content: "朝の港。夜" + "写".repeat(100), copied: 50 });
    expect((await db.writingDay.findFirstOrThrow()).added).toBe(4);
    expect(["insertFromPaste", "insertFromDrop", "historyUndo"].every(isCopiedInput)).toBe(true);
    expect([undefined, "insertText", "insertCompositionText", "insertLineBreak", "deleteByCut"].some(isCopiedInput)).toBe(false);
  });

  it("sums a period and each month for the statistics page", async () => {
    await db.writingDay.createMany({ data: [
      { id: "2026-12-31", added: 50 },
      { id: "2027-01-05", added: 100, removed: 400 },
      { id: "2027-01-06", removed: 30 }, // 削っただけの日は「書いた日」に入れない
      { id: "2027-02-01", added: 21 },
    ] });
    const now = new Date("2027-02-03T12:00:00+09:00");
    const year = await getStatsView(db, { unit: "year", key: "2027" }, now);
    expect(year.writing).toEqual({ chars: 121, days: 2, perDay: 61 });
    expect(year.prev?.writing.chars).toBe(50);
    expect(year.buckets.slice(0, 3).map((b) => b.chars)).toEqual([100, 21, 0]);
    const all = await getStatsView(db, { unit: "all", key: "" }, now);
    expect(all.buckets.map((b) => [b.key, b.chars])).toEqual([["2026", 50], ["2027", 121]]);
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
