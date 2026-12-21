import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { dateFromDeadline, deadlineFromDate, fit, projectContests, saveContest } from "@/server/services/contest";

beforeEach(resetDb);

describe("contest rules", () => {
  it("tells whether a number fits the limits", () => {
    expect(fit("枚数", 70, "枚", 80, 130)).toMatchObject({ state: "under", message: "あと10枚" });
    expect(fit("枚数", 80, "枚", 80, 130)).toMatchObject({ state: "ok" });
    expect(fit("字数", 151_200, "字", null, 150_000)).toMatchObject({ state: "over", message: "1,200字 超えています" });
    expect(fit("字数", 5, "字", null, null).state).toBe("none");
  });

  it("keeps the deadline as the end of the day in Japan", () => {
    const d = deadlineFromDate("2027-03-31")!;
    expect(d.toISOString()).toBe("2027-03-31T14:59:59.000Z");
    expect(dateFromDeadline(d)).toBe("2027-03-31");
  });

  it("counts pages in the contest's own format and the days left, nearest deadline first", async () => {
    const p = await db.novelProject.create({ data: { title: "灯台" } });
    const c = await db.chapter.create({ data: { projectId: p.id, title: "第1章" } });
    // 1段落 50字 × 30段落：40字なら2行ずつで60行、20字なら3行ずつで90行
    await db.scene.create({ data: { chapterId: c.id, title: "a", content: Array(30).fill("あ".repeat(50)).join("\n") } });
    await saveContest(db, p.id, null, { name: "締切なし", cols: "20", rows: "20", minPages: "５", maxPages: "" });
    await saveContest(db, p.id, null, { name: "A賞", cols: "40", rows: "40", minPages: "1", maxPages: "1", deadline: "2027-01-10", minChars: "1,000" });
    const now = new Date("2026-12-21T20:00:00+09:00");
    const r = await projectContests(db, p.id, now);
    expect(r.map((x) => [x.name, x.pages, x.chars, x.state, x.daysLeft, x.deadline])).toEqual([
      ["A賞", 2, 1500, "over", 20, "2027-01-10"],
      ["締切なし", 5, 1500, "ok", null, ""],
    ]);
    expect(r[0].checks.map((x) => [x.label, x.state, x.message])).toEqual([
      ["枚数", "over", "1枚 超えています"],
      ["字数", "ok", "規定内"],
    ]);
  });

  it("rejects a lower limit above the upper limit and a bad url", async () => {
    const p = await db.novelProject.create({ data: { title: "灯台" } });
    await expect(saveContest(db, p.id, null, { name: "賞", minPages: "100", maxPages: "80" })).rejects.toThrow("下限が上限より大きく");
    await expect(saveContest(db, p.id, null, { name: "賞", cols: "5" })).rejects.toThrow("1行の字数は10〜80");
    await expect(saveContest(db, p.id, null, { name: "賞", url: "javascript:alert(1)" })).rejects.toThrow("http");
  });
});
