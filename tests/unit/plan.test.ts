import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { createChapter, createCharacter, createProject, createScene, createWorld } from "@/server/services/novels";
import { planContext, planToText, savePlan } from "@/server/services/plan";
import { parsePlan } from "@/lib/plan";
import { describeContext, writerContext } from "@/server/ai/writer";

beforeEach(resetDb);

async function story() {
  const p = await createProject(db, { title: "灯台の物語" });
  const hal = await createCharacter(db, p.id, { name: "ハル" });
  const mio = await createCharacter(db, p.id, { name: "ミオ" });
  await createWorld(db, p.id, { title: "岬の灯台", category: "地理" });
  const c1 = await createChapter(db, p.id, { title: "第1章" });
  const c2 = await createChapter(db, p.id, { title: "第2章" });
  const s1 = await createScene(db, c1.id, { title: "嵐の夜" });
  const s2 = await createScene(db, c2.id, { title: "翌朝" });
  return { p, hal, mio, c1, c2, s1, s2 };
}

describe("章・シーンのプロット（5W1H・感情）", () => {
  it("5W1H と、人物ごとの感情の流れ（1つの段階に複数の感情・複数の変化）を保存する。「何を」は概要に入る", async () => {
    const { hal, mio, s1 } = await story();
    await savePlan(db, { kind: "scene", id: s1.id }, {
      summary: "  ハルが灯台に登る  ",
      plan: {
        when: "嵐の夜",
        where: "岬の灯台",
        who: { characterIds: [hal.id, mio.id, hal.id], others: "漁師たち" },
        why: "父との約束",
        how: "手回しの発電機",
        emotions: [
          { characterId: hal.id, name: "", beats: [{ emotions: ["不安", "焦り"], note: "" }, { emotions: ["決意"], note: "灯りが消えたのを見て" }, { emotions: ["安堵", "誇り"], note: "灯りが戻る" }] },
          { characterId: null, name: "灯台守の亡霊", beats: [{ emotions: ["懐かしさ"], note: "" }] },
        ],
      },
    });
    const row = await db.scene.findUniqueOrThrow({ where: { id: s1.id } });
    expect(row.summary).toBe("ハルが灯台に登る");
    const plan = parsePlan(row.plan);
    expect(plan.who.characterIds).toEqual([hal.id, mio.id]);
    expect(plan.emotions[0].beats.map((b) => b.emotions)).toEqual([["不安", "焦り"], ["決意"], ["安堵", "誇り"]]);
    expect(plan.emotions[1].name).toBe("灯台守の亡霊");
  });

  it("ほかの作品の人物は外し、何も書いていなければ空（null）にする", async () => {
    const { s1 } = await story();
    const other = await createProject(db, { title: "別の作品" });
    const stranger = await createCharacter(db, other.id, { name: "よその人" });
    await savePlan(db, { kind: "scene", id: s1.id }, { plan: { who: { characterIds: [stranger.id], others: "" }, emotions: [{ characterId: stranger.id, name: "", beats: [] }] } });
    expect((await db.scene.findUniqueOrThrow({ where: { id: s1.id } })).plan).toBeNull();
    // summary を渡さなければ「何を」は変えない
    await db.scene.update({ where: { id: s1.id }, data: { summary: "そのまま" } });
    await savePlan(db, { kind: "scene", id: s1.id }, { plan: { when: "朝" } });
    expect((await db.scene.findUniqueOrThrow({ where: { id: s1.id } })).summary).toBe("そのまま");
    await expect(savePlan(db, { kind: "scene", id: "missing" }, { plan: {} })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("前のシーン（章をまたぐ）の終わりの感情と、場所の候補（世界観・使った場所）を返す", async () => {
    const { hal, s1, s2, c1, c2 } = await story();
    await savePlan(db, { kind: "scene", id: s1.id }, {
      plan: { where: "灯台の最上階", emotions: [{ characterId: hal.id, name: "", beats: [{ emotions: ["不安"], note: "" }, { emotions: ["決意", "覚悟"], note: "" }, { emotions: [], note: "メモだけ" }] }] },
    });
    const ctx = await planContext(db, { kind: "scene", id: s2.id });
    expect(ctx.previousTitle).toBe("嵐の夜");
    expect(ctx.previousEmotions[hal.id]).toEqual(["決意", "覚悟"]);
    expect(ctx.places).toEqual(["岬の灯台", "灯台の最上階"]);
    expect(ctx.characters.map((c) => c.name)).toEqual(["ハル", "ミオ"]);
    // 最初のシーン・章には前がない。章は章どうしでたどる
    expect((await planContext(db, { kind: "scene", id: s1.id })).previousTitle).toBeNull();
    expect((await planContext(db, { kind: "chapter", id: c2.id })).previousTitle).toBe((await db.chapter.findUniqueOrThrow({ where: { id: c1.id } })).title);
  });

  it("壊れた JSON は空として読み、AI に渡す文章では人物を名前にする", async () => {
    const { hal, s1 } = await story();
    expect(parsePlan("{oops").when).toBe("");
    const plan = parsePlan(JSON.stringify({ when: "夜", who: { characterIds: [hal.id], others: "漁師" }, emotions: [{ characterId: hal.id, beats: [{ emotions: ["不安", "焦り"] }, { emotions: ["決意"], note: "灯りを見て" }] }] }));
    expect(planToText(plan, [hal])).toBe("いつ：夜\n誰が：ハル、漁師\n人物の感情の流れ：\n- ハル：不安・焦り → 決意（灯りを見て）");

    // 執筆の AI にも、シーンのプロットが渡る
    await db.scene.update({ where: { id: s1.id }, data: { plan: JSON.stringify(plan) } });
    const text = describeContext(await writerContext(db, s1.id));
    expect(text).toContain("シーンのプロット");
    expect(text).toContain("- ハル：不安・焦り → 決意（灯りを見て）");
  });
});
