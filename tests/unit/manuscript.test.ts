import { beforeEach, describe, expect, it } from "vitest";
import JSZip from "jszip";
import { db, resetDb } from "./helpers";
import { formatPages, parsePageFormat } from "@/lib/page-format";
import { countChars, countLines, manuscriptFileName, manuscriptText, parseInline, plainLine, toKanjiNumber, type Manuscript } from "@/lib/manuscript";
import { getManuscript, manuscriptDocx } from "@/server/services/manuscript";

beforeEach(resetDb);

const ms: Manuscript = {
  title: "灯台の物語",
  logline: "孤独な灯台守と少女",
  chapters: [
    { title: "第1章　出会い", scenes: [{ title: "嵐の夜", content: "　|灯台守《とうだいもり》は《《ひとり》》だった。\n\n　少女が来た。" }, { title: "まだ書いていない", content: "  " }, { title: "朝", content: "　海が光る。" }] },
    { title: "第2章　未着手", scenes: [{ title: "空", content: "" }] },
  ],
};

describe("manuscript notation", () => {
  it("reads ruby and emphasis like novel posting sites", () => {
    expect(parseInline("|灯台守《とうだいもり》は《《ひとり》》だ")).toEqual([{ base: "灯台守", ruby: "とうだいもり" }, { text: "は" }, { emphasis: "ひとり" }, { text: "だ" }]);
    // 「|」がないときは《》の直前の漢字だけに振る
    expect(parseInline("その少女《しょうじょ》")).toEqual([{ text: "その" }, { base: "少女", ruby: "しょうじょ" }]);
    expect(parseInline("｜ハル《春》")).toEqual([{ base: "ハル", ruby: "春" }]);
    expect(parseInline("記法なし")).toEqual([{ text: "記法なし" }]);
    expect(plainLine("|灯台守《とうだいもり》は《《ひとり》》")).toBe("灯台守はひとり");
  });

  it("counts characters without spaces, line breaks or notation", () => {
    expect(countChars("　|灯台守《とうだいもり》は\n\n《《ひとり》》。")).toBe(8);
  });

  it("counts lines and pages in each page format", () => {
    const a40 = "あ".repeat(40);
    expect(countLines("", 40)).toBe(0);
    // 40字ちょうどは1行、41字は2行。空行も1行。ルビは親文字だけ数える
    expect(countLines(`${a40}\n${a40}い\n\n|灯台《とうだい》`, 40)).toBe(5);
    // 句読点・閉じかっこは行頭に来ないよう、前の行にぶら下げる
    expect(countLines(`${a40}。」\n${a40}。い`, 40)).toBe(3);
    // 前後の空行は数えない
    expect(countLines("\n\nあ\n\n", 40)).toBe(1);
    // 原稿用紙は20字で折り返す
    expect(countLines(`${a40}い`, 20)).toBe(3);
    expect([formatPages(40, "40x40"), formatPages(41, "40x40"), formatPages(40, "40x30"), formatPages(22, "20x20")]).toEqual(["1.0ページ", "1.1ページ", "1.4ページ", "1.1枚"]);
    expect([parsePageFormat("20x20"), parsePageFormat("toString"), parsePageFormat(undefined)]).toEqual(["20x20", "40x40", "40x40"]);
  });

  it("makes a safe file name", () => {
    expect(manuscriptFileName('灯台/の:物語?', "docx")).toBe("灯台の物語.docx");
    expect(manuscriptFileName("  ", "txt")).toBe("原稿.txt");
  });
});

describe("manuscript export", () => {
  it("writes plain text with scene titles or scene numbers, skipping empty scenes and chapters", () => {
    const withTitles = manuscriptText(ms, { sceneTitles: true });
    expect(withTitles).toContain("第1章　出会い\n\n◆嵐の夜\n\n　|灯台守《とうだいもり》は《《ひとり》》だった。\n\n　少女が来た。\n\n◆朝");
    expect(withTitles).not.toContain("まだ書いていない");
    expect(withTitles).not.toContain("第2章");
    const noTitles = manuscriptText(ms, { sceneTitles: false });
    expect(noTitles).not.toContain("◆");
    expect(noTitles).toContain("第1章　出会い\n\n一\n\n　|灯台守");
    expect(noTitles).toContain("少女が来た。\n\n二\n\n　海が光る。");
    expect(noTitles).not.toContain("◇");
  });

  it("numbers scenes in kanji from one in each chapter, and leaves a lone scene unnumbered", async () => {
    expect([1, 9, 10, 11, 20, 21, 99, 100, 105, 110, 1234].map(toKanjiNumber)).toEqual(["一", "九", "十", "十一", "二十", "二十一", "九十九", "百", "百五", "百十", "千二百三十四"]);
    const scene = (content: string) => ({ title: "s", content });
    const book = { title: "本", logline: null, chapters: [{ title: "甲", scenes: [scene("A"), scene(""), scene("B")] }, { title: "乙", scenes: [scene("C"), scene("D")] }, { title: "丙", scenes: [scene("E")] }] };
    expect(manuscriptText(book, { sceneTitles: false }).split(/\n+/).filter(Boolean)).toEqual(["本", "甲", "一", "A", "二", "B", "乙", "一", "C", "二", "D", "丙", "E"]);
    const zip = await JSZip.loadAsync(await manuscriptDocx(book, { sceneTitles: false }));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect([...xml.matchAll(/"SceneBreak"\/><\/w:pPr><w:r><w:t xml:space="preserve">(.+?)</g)].map((m) => m[1])).toEqual(["一", "二", "一", "二"]);
  });

  it("builds a Word file with headings, ruby and emphasis", async () => {
    const zip = await JSZip.loadAsync(await manuscriptDocx(ms, { sceneTitles: true }));
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"]));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">灯台の物語</w:t>');
    expect(xml).toContain('<w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">第1章　出会い</w:t>');
    expect(xml).toContain('<w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">嵐の夜</w:t>');
    expect(xml).toMatch(/<w:rt>.*とうだいもり.*<\/w:rt><w:rubyBase>.*灯台守.*<\/w:rubyBase>/);
    expect(xml).toContain('<w:em w:val="dot"/>');
    expect(xml).not.toContain("第2章");
  });

  it("escapes characters that would break the Word file", async () => {
    const zip = await JSZip.loadAsync(await manuscriptDocx({ title: "A&B <C>", logline: null, chapters: [{ title: "章", scenes: [{ title: "s", content: "x < y & z\u0001" }] }] }, { sceneTitles: false }));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("A&amp;B &lt;C&gt;");
    expect(xml).toContain("x &lt; y &amp; z<");
  });

  it("reads chapters and scenes in their order", async () => {
    const p = await db.novelProject.create({ data: { title: "順番", chapters: { create: [{ title: "二", position: 1 }, { title: "一", position: 0 }] } }, include: { chapters: true } });
    const one = p.chapters.find((c) => c.title === "一")!;
    await db.scene.createMany({ data: [{ chapterId: one.id, title: "b", position: 1, content: "B" }, { chapterId: one.id, title: "a", position: 0, content: "A" }] });
    const got = await getManuscript(db, p.id);
    expect(got.chapters.map((c) => [c.title, c.scenes.map((s) => s.title)])).toEqual([["一", ["a", "b"]], ["二", []]]);
    await expect(getManuscript(db, "nope")).rejects.toThrow();
  });
});

describe("scene body", () => {
  it("keeps the indentation at the start of the body", async () => {
    const { sceneInputSchema } = await import("@/lib/validators");
    const parse = (content: string) => sceneInputSchema.parse({ title: "s", content }).content;
    expect(parse("\n\n　書き出し。\r\n　次の段落。  \n\n")).toBe("　書き出し。\n　次の段落。");
    expect(parse(" \u3000\n")).toBeNull();
  });
});
