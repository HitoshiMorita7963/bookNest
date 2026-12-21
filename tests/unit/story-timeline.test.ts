import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { movedIds, setStoryOrder, storyOrderOf, storyTimeline } from "@/server/services/story-timeline";
import { savePlan } from "@/server/services/plan";
import { parsePlan } from "@/lib/plan";

beforeEach(resetDb);

describe("story order", () => {
  it("puts scenes without a story order right after the scene before them in the text", () => {
    const s = (id: string, textOrder: number, storyOrder: number | null) => ({ id, textOrder, storyOrder });
    // c は並べ替えたあとに足したシーン（本文では b の後ろ）
    const r = storyOrderOf([s("a", 0, 1), s("b", 1, 0), s("c", 2, null), s("d", 3, 2)]);
    expect(r.map((x) => x.id)).toEqual(["b", "c", "a", "d"]);
    expect(storyOrderOf([s("x", 0, null), s("y", 1, null)]).map((x) => x.id)).toEqual(["x", "y"]);
  });

  it("marks only the scenes that left the text order", () => {
    const t = (ids: string) => [...ids].map((id) => ({ id, textOrder: "abcde".indexOf(id) }));
    expect([...movedIds(t("abcde"))]).toEqual([]);
    expect([...movedIds(t("eabcd"))]).toEqual(["e"]);
    expect([...movedIds(t("abdce"))].length).toBe(1);
  });

  it("saves the order, lists where time goes back, keeps it when the plan is edited, and resets", async () => {
    const p = await db.novelProject.create({ data: { title: "灯台" } });
    const c = await db.chapter.create({ data: { projectId: p.id, title: "第1章" } });
    const [a, b, d] = await Promise.all(
      ["嵐の夜", "朝", "昔"].map((title, position) => db.scene.create({ data: { chapterId: c.id, title, position, plan: position === 2 ? JSON.stringify({ when: "十年前" }) : null } })),
    );
    await setStoryOrder(db, p.id, [d.id, a.id, b.id]);
    const t = await storyTimeline(db, p.id);
    expect(t.scenes.map((s) => [s.title, s.when, s.moved])).toEqual([
      ["昔", "十年前", true],
      ["嵐の夜", "", false],
      ["朝", "", false],
    ]);
    expect(t.jumps.map((j) => [j.from.title, j.to.title])).toEqual([["朝", "昔"]]);
    expect(t.custom).toBe(true);

    // 5W1H を保存しても作中の順番は変わらない
    await savePlan(db, { kind: "scene", id: d.id }, { plan: { when: "十二年前", storyOrder: 9 } });
    expect(parsePlan((await db.scene.findUniqueOrThrow({ where: { id: d.id } })).plan)).toMatchObject({ when: "十二年前", storyOrder: 0 });

    await expect(setStoryOrder(db, p.id, [a.id, b.id])).rejects.toThrow("シーンが変わって");
    await setStoryOrder(db, p.id, null);
    const back = await storyTimeline(db, p.id);
    expect([back.scenes.map((s) => s.title), back.custom]).toEqual([["嵐の夜", "朝", "昔"], false]);
    // 何も書いていないシーンのプロットは空に戻る
    expect((await db.scene.findUniqueOrThrow({ where: { id: a.id } })).plan).toBeNull();
  });
});
