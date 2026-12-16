import { beforeEach, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { db, resetDb } from "./helpers";
import { createChapter, createCharacter, createPlot, createProject, createScene } from "@/server/services/novels";
import { importPlotFile, importPlotSheet, placeNew, plotSheets, readPlotFile } from "@/server/services/plot-sheet";
import { toXlsx } from "@/server/services/workbook";
import { parseCsv, parsePlotRows } from "@/lib/plot-sheet";
import { parsePlan } from "@/lib/plan";
import { parseFlowNotes } from "@/lib/flow-sheet";

beforeEach(resetDb);

const HEAD = ["章", "シーン", "状態", "何を", "いつ", "どこで", "誰が", "なぜ", "どのように", "感情", "つながり"];

describe("プロットの表を読む", () => {
  it("1行＝1シーン。章が空なら上と同じ章、シーンが空なら章のプロット", () => {
    const p = parsePlotRows([
      HEAD,
      ["第1章", "", "", "嵐の夜の章"],
      ["", "灯台にて", "初稿", "灯りをともす", "夜", "灯台", "ハル、ミオ", "約束", "発電機", "ハル：不安・焦り → 決意（灯りが消えて）\nミオ：心配", "伏線 → 旅立ち：父の鍵"],
      ["", "", "", ""],
      ["第2章", "旅立ち"],
    ]);
    expect(p.errors).toEqual([]);
    expect(p.chapters.map((c) => [c.title, c.fields.summary, c.scenes.map((s) => s.title)])).toEqual([
      ["第1章", "嵐の夜の章", ["灯台にて"]],
      ["第2章", undefined, ["旅立ち"]],
    ]);
    const s = p.chapters[0].scenes[0];
    expect(s).toMatchObject({ row: 3, status: "DRAFT", who: ["ハル", "ミオ"], fields: { summary: "灯りをともす", when: "夜", where: "灯台", why: "約束", how: "発電機" } });
    expect(s.emotions).toEqual([
      { name: "ハル", beats: [{ emotions: ["不安", "焦り"], note: "" }, { emotions: ["決意"], note: "灯りが消えて" }] },
      { name: "ミオ", beats: [{ emotions: ["心配"], note: "" }] },
    ]);
    expect(s.links).toEqual([{ kind: "伏線", target: "旅立ち", note: "父の鍵", row: 3 }]);
  });

  it("列の順番は自由。見出しに説明がついていても読む", () => {
    const p = parsePlotRows([["シーン名", "感情（1行に1人）", "章"], ["A", "ハル：喜び", "第1章"]]);
    expect(p.errors).toEqual([]);
    expect(p.chapters[0].scenes[0].emotions?.[0].name).toBe("ハル");
  });

  it("止めるのは章・シーンの名前がわからない行だけ。ほかは飛ばして行番号つきで知らせる", () => {
    const p = parsePlotRows([HEAD, ["", "A"], ["第1章", "", "構想", "章のこと"], ["第1章", "B", "途中", "前"], ["第1章", "B", "", "後"], ["第1章", "C", "", "", "", "", "", "", "", "ハル 不安"], ["", "", "初稿"]]);
    expect(p.errors.map((e) => e.row)).toEqual([2, 7]);
    expect(p.warnings.map((w) => w.row)).toEqual([4, 5, 6, 0]);
    expect(p.chapters[0].fields.summary).toBe("章のこと");
    expect(p.chapters[0].scenes.map((s) => [s.title, s.fields.summary, s.emotions])).toEqual([
      ["B", "後", undefined],
      ["C", undefined, undefined],
    ]);
    expect(parsePlotRows([["名前", "内容"]]).errors[0].message).toContain("見出し");
  });

  it("CSV：引用符の中の改行・カンマ・\"\" を読む", () => {
    expect(parseCsv('章,シーン,感情\r\n第1章,"A,B","ハル：不安\nミオ：""期待"""\n')).toEqual([
      ["章", "シーン", "感情"],
      ["第1章", "A,B", 'ハル：不安\nミオ："期待"'],
    ]);
  });

  it("新しいものを表の位置に入れる", () => {
    expect(placeNew(["a", "b", "c"], ["a", "x", "b"], new Set(["x"]))).toEqual(["a", "x", "b", "c"]);
    expect(placeNew(["a", "b"], ["y", "b"], new Set(["y"]))).toEqual(["a", "y", "b"]);
    expect(placeNew(["a"], ["x", "y"], new Set(["x", "y"]))).toEqual(["a", "x", "y"]);
  });
});

describe("プロットの取り込み", () => {
  async function story() {
    const p = await createProject(db, { title: "灯台の物語" });
    const hal = await createCharacter(db, p.id, { name: "ハル" });
    const ch = await createChapter(db, p.id, { title: "第1章" });
    const a = await createScene(db, ch.id, { title: "灯台にて", summary: "前の何を", content: "本文", status: "DRAFT" });
    const b = await createScene(db, ch.id, { title: "翌朝" });
    return { p, hal, ch, a, b };
  }

  it("同じ名前は書いたセルだけ上書き、新しいシーンは表の位置に入る、つながりもできる", async () => {
    const { p, hal, ch, a, b } = await story();
    const parsed = parsePlotRows([
      HEAD,
      ["第1章", "灯台にて", "", "", "嵐の夜", "", "ハル、港の人", "", "", "ハル：不安 → 安堵"],
      ["第1章", "嵐のあと", "構想", "灯台を降りる", "", "", "", "", "", "", "原因 → 灯台にて"],
      ["第1章", "翌朝"],
      ["第2章", "旅立ち", "", "", "", "", "", "", "", "", "伏線 → 第1章 / 翌朝：鍵"],
    ]);
    const dry = await importPlotSheet(db, p.id, parsed, { dryRun: true });
    expect(dry).toMatchObject({ errors: [], chapters: { created: 1, updated: 1 }, scenes: { created: 2, updated: 2 }, links: 2 });
    expect(dry.warnings.map((w) => w.message).join()).toContain("港の人");
    expect(await db.scene.count()).toBe(2);

    await importPlotSheet(db, p.id, parsed);
    const scenes = await db.scene.findMany({ where: { chapterId: ch.id }, orderBy: { position: "asc" } });
    expect(scenes.map((s) => s.title)).toEqual(["灯台にて", "嵐のあと", "翌朝"]);
    const lighthouse = scenes[0];
    expect(lighthouse).toMatchObject({ id: a.id, summary: "前の何を", content: "本文", status: "DRAFT" });
    const plan = parsePlan(lighthouse.plan);
    expect(plan).toMatchObject({ when: "嵐の夜", who: { characterIds: [hal.id], others: "港の人" } });
    expect(plan.emotions[0]).toMatchObject({ characterId: hal.id, beats: [{ emotions: ["不安"] }, { emotions: ["安堵"] }] });
    expect(scenes[1]).toMatchObject({ status: "OUTLINE", summary: "灯台を降りる" });
    const links = await db.sceneLink.findMany();
    expect(links.map((l) => [l.kind, l.toId])).toEqual(expect.arrayContaining([["原因", a.id], ["伏線", b.id]]));
    const chapters = await db.chapter.findMany({ where: { projectId: p.id }, orderBy: { position: "asc" } });
    expect(chapters.map((c) => c.title)).toEqual(["第1章", "第2章"]);

    // 同じ表をもう一度取り込んでも増えない
    await importPlotSheet(db, p.id, parsed);
    expect(await db.scene.count()).toBe(4);
    expect(await db.sceneLink.count()).toBe(2);
  });

  it("つながりは向きか種類が違えば別の線。どちらも同じなら1本にまとめてメモを並べる。書き出しても戻せる", async () => {
    const { p, a, b } = await story();
    const parsed = parsePlotRows([
      HEAD,
      ["第1章", "灯台にて", "", "", "", "", "", "", "", "", "伏線 → 翌朝：鍵：古い\n伏線 → 翌朝：手紙\n原因 → 翌朝"],
      ["第1章", "翌朝", "", "", "", "", "", "", "", "", "回想 → 灯台にて：父の声"],
    ]);
    const r = await importPlotSheet(db, p.id, parsed);
    expect(r).toMatchObject({ errors: [], links: 3 });
    expect(r.warnings.map((w) => w.row)).toEqual([2]);
    const rows = async () => (await db.sceneLink.findMany({ orderBy: { createdAt: "asc" } })).map((l) => [l.fromId, l.toId, l.kind, l.note]);
    const want = [
      [a.id, b.id, "伏線", "鍵：古い／手紙"],
      [a.id, b.id, "原因", null],
      [b.id, a.id, "回想", "父の声"],
    ];
    expect(await rows()).toEqual(want);
    // 書き出した表・元の表を入れ直しても増えない
    const again = await importPlotFile(db, p.id, { buf: await toXlsx(await plotSheets(db, p.id)), name: "a.xlsx" });
    expect(again).toMatchObject({ errors: [], warnings: [], links: 3 });
    await importPlotSheet(db, p.id, parsed);
    expect(await rows()).toEqual(want);
  });

  it("つながりの先が見つからなければ、そこだけ飛ばす。章がわからない行があれば何も保存しない", async () => {
    const { p } = await story();
    const parsed = parsePlotRows([HEAD, ["第1章", "新しい", "", "", "", "", "", "", "", "", "回想 → ないシーン"]]);
    const r = await importPlotSheet(db, p.id, parsed, { dryRun: true });
    expect(r).toMatchObject({ errors: [], links: 0, scenes: { created: 1 }, warnings: [{ row: 2, message: "つながりの先のシーン「ないシーン」が見つからないので飛ばします" }] });
    const csv = Buffer.from(`${HEAD.join(",")}\n,章がない\n第1章,新しい\n`);
    await expect(importPlotFile(db, p.id, { buf: csv, name: "plot.csv" })).rejects.toThrow("取り込めない行があります");
    expect(await db.scene.count()).toBe(2);
  });

  it("書き出した Excel をそのまま取り込める（往復しても変わらない）", async () => {
    const { p, a, b } = await story();
    await importPlotSheet(db, p.id, parsePlotRows([HEAD, ["第1章", "灯台にて", "", "", "夜", "", "ハル、港の人", "", "", "ハル：不安・焦り → 決意（灯りが消えて）", "伏線 → 翌朝：鍵"]]));
    const before = await db.scene.findUniqueOrThrow({ where: { id: a.id } });
    const xlsx = await toXlsx(await plotSheets(db, p.id));
    const { plot, sheets } = await readPlotFile(xlsx, "plot.xlsx");
    const rows = plot!;
    expect(sheets).toEqual(["プロット", "メインイベント"]);
    expect(rows[0]).toEqual(HEAD);
    expect(rows[2]).toEqual(["第1章", "灯台にて", "初稿", "前の何を", "夜", "", "ハル、港の人", "", "", "ハル：不安・焦り → 決意（灯りが消えて）", "伏線 → 翌朝：鍵"]);
    const r = await importPlotFile(db, p.id, { buf: xlsx, name: "plot.xlsx" });
    expect(r).toMatchObject({ errors: [], chapters: { created: 0 }, scenes: { created: 0, updated: 2 } });
    const after = await db.scene.findUniqueOrThrow({ where: { id: a.id } });
    expect(parsePlan(after.plan)).toEqual(parsePlan(before.plan));
    expect(await db.sceneLink.findFirst({ where: { fromId: a.id, toId: b.id } })).toMatchObject({ kind: "伏線", note: "鍵" });
  });

  it("「プロット」と「メインイベント」を一緒に取り込む。片方に誤りがあれば両方とも保存しない", async () => {
    const { p } = await story();
    const old = await createPlot(db, p.id, { title: "岸を送る", summary: "前の内容", notes: "自分のメモ", status: "DRAFT" });
    const book = async (events: (string | number)[][]) => {
      const wb = new ExcelJS.Workbook();
      const ev = wb.addWorksheet("メインイベント");
      ev.addRow(["No", "章", "イベント", "起きること", "開示", "狙い（読者にどう思わせるか）"]);
      events.forEach((r) => ev.addRow(r));
      const ws = wb.addWorksheet("プロット");
      ws.addRow(HEAD);
      ws.addRow(["第1章", "新しいシーン"]);
      wb.addWorksheet("書き方").addRow(["章", "シーン"]);
      return { buf: Buffer.from(await wb.xlsx.writeBuffer()), name: "a.xlsx" };
    };
    const bad = await book([[1, "第1章", "", "名前がない"]]);
    expect((await importPlotFile(db, p.id, bad, { dryRun: true })).errors).toEqual([{ row: 2, sheet: "メインイベント", message: "イベントが空です" }]);
    await expect(importPlotFile(db, p.id, bad)).rejects.toThrow("取り込めない行があります");
    expect(await db.scene.count()).toBe(2);

    const good = await book([[1, "第1章", "母の死", "遺体を見つける", "・掟\n・帳面", "祖母が怪しい"], [2, "第2章", "岸を送る", "", "室井の誘導"], [3], ["", "", "付録"]]);
    const r = await importPlotFile(db, p.id, good);
    expect(r).toMatchObject({ errors: [], scenes: { created: 1 }, events: { created: 2, updated: 1 }, sheets: ["プロット", "メインイベント"], ignored: ["書き方"] });
    const rows = async () => (await db.plot.findMany({ where: { projectId: p.id }, orderBy: { position: "asc" } })).map((x) => [x.title, x.summary, x.status, parseFlowNotes(x.notes)]);
    const want = [
      ["母の死", "遺体を見つける", "IDEA", { memo: "", chapter: "第1章", reveal: "・掟\n・帳面", aim: "祖母が怪しい" }],
      ["岸を送る", "前の内容", "DRAFT", { memo: "自分のメモ", chapter: "第2章", reveal: "室井の誘導", aim: "" }],
      ["付録", null, "IDEA", { memo: "", chapter: "", reveal: "", aim: "" }],
    ];
    expect(await rows()).toEqual(want);
    expect((await db.plot.findFirstOrThrow({ where: { title: "岸を送る" } })).id).toBe(old.id);

    // 書き出したものを取り込んでも変わらない
    const again = await importPlotFile(db, p.id, { buf: await toXlsx(await plotSheets(db, p.id)), name: "b.xlsx" });
    expect(again).toMatchObject({ errors: [], warnings: [], events: { created: 0, updated: 3 } });
    expect(await rows()).toEqual(want);
  });

  it("Excel で作った表（見出しだけ別の順番）も読める。Shift_JIS の CSV も読める", async () => {
    const { p } = await story();
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("メモ").addRow(["シーン", "章"]);
    const ws = wb.addWorksheet("プロット");
    ws.addRow(["シーン", "章", "何を"]);
    ws.addRow(["新しいシーン", "第1章", "書いたこと"]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    expect((await importPlotFile(db, p.id, { buf, name: "a.xlsx" }, { dryRun: true })).scenes).toEqual({ created: 1, updated: 0 });

    // 「プロット」シートがなければ、ほかのシートは読まずに止める
    ws.name = "プロット案";
    const other = Buffer.from(await wb.xlsx.writeBuffer());
    await expect(importPlotFile(db, p.id, { buf: other, name: "a.xlsx" })).rejects.toThrow("「プロット」「メインイベント」という名前のシートがないので、取り込めません（今のシート：「メモ」「プロット案」）");
    expect(await db.scene.count()).toBe(2);

    // 「章,シーン\n第1章,あ」を Shift_JIS で
    const sjis = Buffer.from([0x8f, 0xcd, 0x2c, 0x83, 0x56, 0x81, 0x5b, 0x83, 0x93, 0x0a, 0x91, 0xe6, 0x31, 0x8f, 0xcd, 0x2c, 0x82, 0xa0, 0x0a]);
    const r = await importPlotFile(db, p.id, { buf: sjis, name: "a.csv" }, { dryRun: true });
    expect(r).toMatchObject({ errors: [], scenes: { created: 1 } });
  });
});
