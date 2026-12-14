import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { createChapter, createCharacter, createProject, createScene } from "@/server/services/novels";
import { importProject, importProjectStrict } from "@/server/services/project-import";
import { IMPORT_SAMPLE, parseEmotionFlow, parseProjectImport } from "@/lib/project-import";
import { parsePlan } from "@/lib/plan";

beforeEach(resetDb);

describe("取り込み形式の読み取り", () => {
  it("見本をすべて読める（誤りなし）", () => {
    const p = parseProjectImport(IMPORT_SAMPLE);
    expect(p.errors).toEqual([]);
    expect(p.project?.fields).toMatchObject({ title: "灯台の物語", status: "WRITING", genre: "ファンタジー" });
    expect(p.project?.fields.synopsis).toContain("岬の灯台を守るハル");
    expect(p.characters.map((c) => c.title)).toEqual(["ハル", "ミオ"]);
    expect(p.characters[0].relations).toEqual([expect.objectContaining({ target: "ミオ", label: "幼馴染", notes: "いつも助け合う" })]);
    expect(p.world[0].fields).toEqual({ category: "地理", content: "港町のはずれ、岬の先に立つ古い灯台。" });
    expect(p.plots[0]).toMatchObject({ title: "起：嵐の夜", fields: { status: "OUTLINE" } });
    const scene = p.chapters[0].scenes[0];
    expect(scene.fields).toMatchObject({ status: "DRAFT", when: "嵐の夜", where: "岬の灯台の最上階" });
    expect(scene.who).toEqual(["ハル", "ミオ", "港の漁師たち"]);
    // ``` で囲んだ本文は、行頭の全角スペースもそのまま
    expect(scene.fields.content).toBe("　その夜、灯台守のハルはひとりだった。\n　窓を打つ雨の音だけが、部屋を満たしていた。");
    expect(scene.links).toEqual([expect.objectContaining({ kind: "伏線", target: "旅立ち", note: "父の古い鍵" })]);
    expect(p.notes[0]).toMatchObject({ title: "灯台の鍵の由来", tags: ["伏線", "小道具"], fields: { category: "SETTING" } });
  });

  it("感情の流れ：1つの段階に複数の感情、きっかけは（）", () => {
    expect(parseEmotionFlow("不安・焦り → 決意（灯りが消えたのを見て） -> 安堵")).toEqual([
      { emotions: ["不安", "焦り"], note: "" },
      { emotions: ["決意"], note: "灯りが消えたのを見て" },
      { emotions: ["安堵"], note: "" },
    ]);
  });

  it("大見出しがなければ、プロットだけ（# 章 → ## シーン）として読む", () => {
    const p = parseProjectImport("# 第1章\n何を：はじまり\n\n## 灯台にて\nなぜ：約束のため\n続きの行");
    expect(p.errors).toEqual([]);
    expect(p.chapters[0]).toMatchObject({ title: "第1章", fields: { summary: "はじまり" } });
    expect(p.chapters[0].scenes[0].fields.why).toBe("約束のため\n続きの行");
  });

  it("読めない行・わからない状態は、行番号つきの誤りにする", () => {
    const p = parseProjectImport("# 人物\n## ハル\nなにか変な行\n# 本文\n## 第1章\n### A\n状態：途中");
    expect(p.errors.map((e) => e.line)).toEqual([3, 7]);
  });
});

describe("作品への取り込み", () => {
  it("新しい作品として、すべての種類をまとめて作る", async () => {
    const r = await importProjectStrict(db, { projectId: null, text: IMPORT_SAMPLE });
    expect(r).toMatchObject({
      project: "created",
      characters: { created: 2, updated: 0 },
      relationships: 2,
      world: { created: 1 },
      plots: { created: 1 },
      chapters: { created: 2 },
      scenes: { created: 2 },
      sceneLinks: 1,
      notes: { created: 1 },
    });
    expect(r.warnings.join()).toContain("港の漁師たち");
    const p = await db.novelProject.findUniqueOrThrow({
      where: { id: r.projectId! },
      include: { characters: true, relationships: true, worldSettings: true, plots: true, chapters: { include: { scenes: true } }, sceneLinks: true },
    });
    expect(p).toMatchObject({ title: "灯台の物語", status: "WRITING", theme: "約束と旅立ち" });
    expect(p.relationships).toHaveLength(2);
    const hal = p.characters.find((c) => c.name === "ハル")!;
    const scene = p.chapters.find((c) => c.title === "第1章　嵐の夜")!.scenes[0];
    expect(scene).toMatchObject({ title: "灯台にて", status: "DRAFT" });
    const plan = parsePlan(scene.plan);
    // 登録した人物は ID で、いない人物は名前のまま
    expect(plan.who.characterIds).toHaveLength(2);
    expect(plan.who.others).toBe("港の漁師たち");
    expect(plan.emotions[0]).toMatchObject({ characterId: hal.id, beats: [{ emotions: ["不安", "焦り"] }, { emotions: ["決意"] }, { emotions: ["安堵"] }] });
    expect(p.sceneLinks).toEqual([expect.objectContaining({ kind: "伏線", note: "父の古い鍵", fromId: scene.id })]);
    const notes = await db.creativeNote.findMany({ where: { usedIn: { some: { projectId: p.id } } }, include: { tags: { include: { tag: true } } } });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: "灯台の鍵の由来", category: "SETTING", status: "IN_USE" });
    expect(notes[0].tags.map((t) => t.tag.name).sort()).toEqual(["伏線", "小道具"]);
  });

  it("今の作品へ：同じ名前は、書いてある項目だけ上書きする（ほかは残す）", async () => {
    const p = await createProject(db, { title: "灯台の物語", genre: "ミステリー" });
    await createCharacter(db, p.id, { name: "ハル", role: "主人公", age: "17" });
    const ch = await createChapter(db, p.id, { title: "第1章", summary: "前の要約" });
    const sc = await createScene(db, ch.id, { title: "灯台にて", content: "書きかけの本文", status: "DRAFT" });
    const text = "# 人物\n## ハル\n年齢：18\n## ミオ\n\n# 本文\n## 第1章\n### 灯台にて\nいつ：夜\n### 翌朝\nつながり：\n- 原因 → 灯台にて";
    const dry = await importProject(db, { projectId: p.id, text, dryRun: true });
    expect(dry).toMatchObject({ errors: [], characters: { created: 1, updated: 1 }, chapters: { created: 0, updated: 1 }, scenes: { created: 1, updated: 1 }, sceneLinks: 1 });
    expect(await db.character.count()).toBe(1); // 確認だけでは保存しない

    await importProjectStrict(db, { projectId: p.id, text });
    const hal = await db.character.findFirstOrThrow({ where: { name: "ハル" } });
    expect(hal).toMatchObject({ role: "主人公", age: "18" });
    expect(await db.novelProject.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ genre: "ミステリー" });
    const scene = await db.scene.findUniqueOrThrow({ where: { id: sc.id } });
    expect(scene).toMatchObject({ content: "書きかけの本文", status: "DRAFT" });
    expect(parsePlan(scene.plan).when).toBe("夜");
    expect((await db.chapter.findUniqueOrThrow({ where: { id: ch.id } })).summary).toBe("前の要約");
    expect(await db.scene.count({ where: { chapterId: ch.id } })).toBe(2);
    expect(await db.sceneLink.findFirst({ where: { toId: sc.id } })).toMatchObject({ kind: "原因" });

    // 同じものをもう一度取り込んでも、増えない
    await importProjectStrict(db, { projectId: p.id, text });
    expect(await db.character.count()).toBe(2);
    expect(await db.scene.count()).toBe(2);
    expect(await db.sceneLink.count()).toBe(1);
  });

  it("誤りがあれば何も保存しない", async () => {
    const p = await createProject(db, { title: "物語" });
    const text = "# 人物\n## ハル\n# 本文\n## 第1章\n### A\nつながり：\n- 伏線 → ないシーン";
    const dry = await importProject(db, { projectId: p.id, text, dryRun: true });
    expect(dry.errors).toEqual([{ line: 7, message: "つながりの先のシーン「ないシーン」が見つかりません" }]);
    await expect(importProjectStrict(db, { projectId: p.id, text })).rejects.toThrow("取り込めない行があります");
    expect(await db.character.count()).toBe(0);
    expect(await db.chapter.count()).toBe(0);
  });

  it("同じ2つのシーンのつながりを2回書いたら誤り（逆向きでも）", async () => {
    const r = await importProject(db, { projectId: null, text: "# 作品\nタイトル：物語\n# 本文\n## 章\n### A\nつながり：\n- 伏線 → B\n### B\nつながり：\n- 回想 → A", dryRun: true });
    expect(r.errors).toEqual([{ line: 10, message: expect.stringContaining("2回書かれています") }]);
  });

  it("新しい作品にはタイトルが必要", async () => {
    const r = await importProject(db, { projectId: null, text: "# 人物\n## ハル", dryRun: true });
    expect(r.errors[0].message).toContain("タイトル");
  });
});
