import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { parseCharacterRows, parseRelationRows } from "@/lib/character-sheet";
import { characterSheets, importCharacterFile } from "@/server/services/character-sheet";
import { toXlsx } from "@/server/services/workbook";

beforeEach(resetDb);

const xlsx = (sheets: { name: string; headers: string[]; rows: string[][] }[]) => toXlsx(sheets);

describe("character sheet rows", () => {
  it("reads characters by header name, merges the same name and keeps only written cells", () => {
    const r = parseCharacterRows([
      ["名前", "性格（長所・短所）", "口調", "メモ"],
      ["ハル", "無口", "", ""],
      ["", "", "", ""],
      ["", "優しい", "", ""],
      ["ハ ル", "", "俺", ""],
    ]);
    expect(r.characters).toEqual([{ name: "ハル", row: 2, fields: { personality: "無口", speechStyle: "俺" } }]);
    expect(r.errors).toEqual([{ row: 4, message: "名前が空です" }]);
    expect(r.warnings.map((w) => w.row)).toEqual([5]);
  });

  it("needs the headers and the three cells of a relation", () => {
    expect(parseCharacterRows([["役割"], ["主人公"]]).errors[0].message).toContain("「名前」");
    const r = parseRelationRows([
      ["人物", "相手", "関係", "メモ"],
      ["ハル", "ミオ", "幼馴染", "隣の家"],
      ["ハル", "", "兄", ""],
      ["ミオ", "ミオ", "自分", ""],
    ]);
    expect(r.relations).toEqual([{ from: "ハル", to: "ミオ", label: "幼馴染", notes: "隣の家", row: 2 }]);
    expect(r.errors).toEqual([{ row: 3, message: "相手が空です" }]);
    expect(r.warnings.map((w) => w.row)).toEqual([4]);
  });
});

describe("character import", () => {
  async function project() {
    const p = await db.novelProject.create({ data: { title: "灯台" } });
    const hal = await db.character.create({ data: { projectId: p.id, name: "ハル", role: "主人公", personality: "無口", position: 0 } });
    return { p, hal };
  }

  it("updates by name, adds new people at the end, and links relations to both", async () => {
    const { p, hal } = await project();
    const buf = await xlsx([
      { name: "人物", headers: ["名前", "役割", "性格"], rows: [["ハル", "", "無口で優しい"], ["ミオ", "ヒロイン", ""]] },
      { name: "関係", headers: ["人物", "相手", "関係", "メモ"], rows: [["ハル", "ミオ", "幼馴染", ""], ["ハル", "ソラ", "兄", ""]] },
      { name: "メモ", headers: ["x"], rows: [["読まない"]] },
    ]);
    const check = await importCharacterFile(db, p.id, { buf, name: "a.xlsx" }, { dryRun: true });
    expect([check.characters, check.relations, check.sheets, check.ignored, check.errors]).toEqual([{ created: 1, updated: 1 }, { created: 1, updated: 0 }, ["人物", "関係"], ["メモ"], []]);
    expect(check.warnings.map((w) => [w.sheet, w.row, w.message])).toEqual([["関係", 3, "「ソラ」は作品の人物にいないので、この関係は飛ばします"]]);
    expect(await db.character.count()).toBe(1);

    await importCharacterFile(db, p.id, { buf, name: "a.xlsx" });
    const chars = await db.character.findMany({ where: { projectId: p.id }, orderBy: { position: "asc" } });
    expect(chars.map((c) => [c.name, c.role, c.personality, c.position])).toEqual([
      ["ハル", "主人公", "無口で優しい", 0],
      ["ミオ", "ヒロイン", null, 1],
    ]);
    expect(chars[0].id).toBe(hal.id);
    const rels = await db.characterRelationship.findMany({ include: { from: true, to: true } });
    expect(rels.map((r) => [r.from.name, r.to.name, r.label])).toEqual([["ハル", "ミオ", "幼馴染"]]);

    // 書き出したものをそのまま取り込むと、増えずに更新になる
    const again = await importCharacterFile(db, p.id, { buf: await toXlsx(await characterSheets(db, p.id)), name: "b.xlsx" });
    expect([again.characters, again.relations]).toEqual([{ created: 0, updated: 2 }, { created: 0, updated: 1 }]);
    expect([await db.character.count(), await db.characterRelationship.count()]).toEqual([2, 1]);
  });

  it("reads a CSV as the 人物 table and saves nothing when a row is broken", async () => {
    const { p } = await project();
    const ok = Buffer.from("\uFEFF名前,年齢\nミオ,17\n");
    expect((await importCharacterFile(db, p.id, { buf: ok, name: "c.csv" })).characters).toEqual({ created: 1, updated: 0 });
    const bad = Buffer.from("名前,年齢\nソラ,9\n,20\n");
    expect((await importCharacterFile(db, p.id, { buf: bad, name: "c.csv" }, { dryRun: true })).errors).toEqual([{ row: 3, message: "名前が空です" }]);
    await expect(importCharacterFile(db, p.id, { buf: bad, name: "c.csv" })).rejects.toThrow("取り込めない行があります");
    expect(await db.character.count({ where: { name: "ソラ" } })).toBe(0);
  });

  it("refuses a workbook without the two sheets", async () => {
    const { p } = await project();
    const buf = await xlsx([{ name: "Sheet1", headers: ["名前"], rows: [["ハル"]] }]);
    await expect(importCharacterFile(db, p.id, { buf, name: "a.xlsx" })).rejects.toThrow("「人物」「関係」という名前のシートがない");
  });
});
