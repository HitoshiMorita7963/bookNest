import { describe, expect, it } from "vitest";
import { findEndings, findRepeats, findTypos, proofread } from "@/lib/proofread";

const at = (text: string, issues: { start: number; end: number; message: string }[]) => issues.map((i) => [text.slice(i.start, i.end), i.message]);

describe("proofread", () => {
  it("finds the same word used close together, but not names or far apart", () => {
    const t = "静かな夜だった。ハルは静かに窓を開けた。ハルが笑う。";
    expect(at(t, findRepeats(t, ["ハル"]))).toEqual([["静か", "「静か」が近くでくり返されています"]]);
    // 離れていれば知らせない
    const far = `静かな夜。${"あ".repeat(130)}静かな朝。`;
    expect(findRepeats(far)).toEqual([]);
    // 同じかたまりの中では1回だけ
    expect(findRepeats("灯台、灯台、灯台、灯台。")).toHaveLength(1);
  });

  it("finds runs of the same sentence ending outside dialogue", () => {
    const t = "雨が降った。風が吹いた。\n「行こう」\n窓が鳴った。私は眠る。";
    const r = findEndings(t);
    expect(r.map((i) => i.message)).toEqual(["「〜た。」で終わる文が3文続いています"]);
    expect(t.slice(r[0].start, r[0].end)).toBe("雨が降った。風が吹いた。\n「行こう」\n窓が鳴った。");
    expect(findEndings("雨が降った。風が吹く。窓が鳴った。")).toEqual([]);
  });

  it("finds mechanical mistakes and notation", () => {
    const t = "　私のの本を見れる。「待って、、と言った。\n彼は……走った。本当?嘘！そうだ\n灯り―消えた";
    expect(at(t, findTypos(t)).map(([s, m]) => `${s}：${m}`)).toEqual(
      expect.arrayContaining([
        "のの：「のの」と助詞が重なっています",
        "見れる：ら抜き言葉かもしれません（「見られ…」）",
        "、、：句読点が重なっています",
        "「：「「」が閉じられていません",
        "?：半角の「?」です。小説では全角（？）が一般的です",
        "?：「！」「？」の後は、全角スペースを1つ空けるのが一般的です",
        "！：「！」「？」の後は、全角スペースを1つ空けるのが一般的です",
        "―：ダッシュ（―）は2つずつ（――）使うのが一般的です",
      ]),
    );
    // 正しい書き方は知らせない
    expect(findTypos("　ののしる。ははは。「見られる」……――。本当？　嘘！」")).toEqual([
      expect.objectContaining({ message: "「」」に対応する「「」がありません" }),
    ]);
    // 字下げの多い文章で、字下げのない段落
    const p = "　一つ目。\n　二つ目。\n三つ目。\n「セリフ」";
    expect(at(p, findTypos(p))).toEqual([["三", "この段落だけ字下げ（行頭の全角スペース）がありません"]]);
  });

  it("sorts all issues in text order", () => {
    const r = proofread("私のの本。静かな静かな夜。");
    expect(r.map((i) => i.kind)).toEqual(["typo", "repeat"]);
  });
});

describe("AI proofreading results", () => {
  it("keeps only issues found in the text, once each, and drops no-op suggestions", async () => {
    const { keepFound } = await import("@/server/ai/proofreader");
    const text = "空は鉛のように重い綿菓子だった。彼はは走った。";
    const r = keepFound(
      [
        { type: "typo", quote: "彼はは", suggestion: "彼は", reason: "助詞の重なり" },
        { type: "typo", quote: "彼はは", suggestion: "彼は", reason: "同じ指摘" },
        { type: "metaphor", quote: "鉛のように重い綿菓子", suggestion: "鉛のように重い", reason: "重さと軽さが矛盾" },
        { type: "grammar", quote: "本文にない文", suggestion: "x", reason: "見つからない" },
        { type: "other", quote: "走った", suggestion: "走った", reason: "変わらない" },
        { type: "unknown" as never, quote: "空", suggestion: "", reason: "" },
      ],
      text,
    );
    expect(r).toEqual([
      { type: "typo", quote: "彼はは", suggestion: "彼は", reason: "助詞の重なり" },
      { type: "metaphor", quote: "鉛のように重い綿菓子", suggestion: "鉛のように重い", reason: "重さと軽さが矛盾" },
      { type: "other", quote: "走った", suggestion: "", reason: "変わらない" },
    ]);
  });
});

describe("read aloud", () => {
  it("splits sentences with their positions and reads ruby", async () => {
    const { speechChunks } = await import("@/lib/read-aloud");
    const t = "　|灯台《とうだい》が光る。「行こう！」と言った。\n\n《《朝》》だ";
    const r = speechChunks(t);
    expect(r.map((c) => [t.slice(c.start, c.end), c.speech])).toEqual([
      ["　|灯台《とうだい》が光る。", "とうだいが光る。"],
      ["「行こう！」", "「行こう！」"],
      ["と言った。", "と言った。"],
      ["《《朝》》だ", "朝だ"],
    ]);
    // カーソルのある文から
    expect(speechChunks(t, t.indexOf("言った")).map((c) => c.speech)).toEqual(["と言った。", "朝だ"]);
  });
});

describe("codex", () => {
  it("lists characters and world settings that appear in the text, in order", async () => {
    const { codexInText } = await import("@/lib/codex");
    const ch = (id: string, name: string) => ({ id, name, role: null, age: null, appearance: null, personality: null, speechStyle: null, goal: null });
    const r = codexInText("ミオは灯台へ。ハルが待つ灯台。", {
      characters: [ch("h", "ハル"), ch("m", "ミオ"), ch("x", "空"), ch("n", "ナギ")],
      world: [{ id: "w", title: "灯台", category: "地理", content: "" }],
    });
    expect(r.map((x) => [x.id, x.count])).toEqual([["m", 1], ["w", 2], ["h", 1]]);
  });
});

describe("foreshadow threads", () => {
  it("orders threads by the planting scene and tells their state", async () => {
    const { foreshadowThreads } = await import("@/server/services/scene-map");
    const node = (id: string, order: number, chars: number) => ({ id, title: id, status: "IDEA", chapterId: "c", chapterTitle: "第1章", chapterIndex: 0, order, summary: "", chars, who: [] });
    const nodes = [node("a", 0, 10), node("b", 1, 10), node("c", 2, 0), node("d", 3, 0)];
    const link = (id: string, fromId: string, toId: string, kind = "伏線" as const) => ({ id, fromId, toId, kind, note: null });
    const r = foreshadowThreads({ nodes, links: [link("4", "c", "d"), link("1", "a", "b"), link("2", "a", "c"), link("3", "b", "a"), { ...link("5", "a", "d"), kind: "回想" as const }] });
    expect(r.map((t) => [t.id, t.state])).toEqual([
      ["1", "done"],
      ["2", "waiting"],
      ["3", "reversed"],
      ["4", "unwritten"],
    ]);
  });
});

describe("term rules and name typos", () => {
  it("finds words that break the project's rules, but not inside the preferred word", async () => {
    const { findTerms, findNameTypos, proofread } = await import("@/lib/proofread");
    const t = "ひとりで歩いた。独りの夜。ハルカとハルが来た。";
    const r = findTerms(t, [
      { preferred: "一人", variants: ["ひとり", "独り"] },
      { preferred: "ハルカ", variants: ["ハル"] },
    ]);
    expect(r.map((i) => [t.slice(i.start, i.end), i.fix])).toEqual([
      ["ひとり", "一人"],
      ["独り", "一人"],
      ["ハル", "ハルカ"],
    ]);
    expect(r[2].start).toBe(t.lastIndexOf("ハル"));
    // 人物名と1字違いのカタカナ
    const n = "ミオリとミオルとミオリナ、ミオ、カナリア。";
    expect(findNameTypos(n, ["ミオリ", "ハル"]).map((i) => [n.slice(i.start, i.end), i.message, i.fix])).toEqual([
      ["ミオル", "人物名「ミオリ」の打ち間違いかもしれません", "ミオリ"],
      ["ミオリナ", "人物名「ミオリ」の打ち間違いかもしれません", "ミオリ"],
      ["ミオ", "人物名「ミオリ」の打ち間違いかもしれません", "ミオリ"],
    ]);
    // ルビの読みの中は見ない（傍点の中は見る）
    expect(findTerms("|一人《ひとり》と《《ひとり》》", [{ preferred: "一人", variants: ["ひとり"] }]).map((i) => i.start)).toEqual([11]);
    expect(findNameTypos("|美織《ミオル》", ["ミオリ"])).toEqual([]);
    expect(proofread("ひとり。", { terms: [{ preferred: "一人", variants: ["ひとり"] }] }).map((i) => i.kind)).toEqual(["term"]);
  });
});

describe("term rule input", () => {
  it("splits variants by line breaks or commas and drops duplicates", async () => {
    const { termRuleInputSchema } = await import("@/lib/validators");
    expect(termRuleInputSchema.parse({ preferred: " 一人 ", variants: "ひとり、独り\nひとり, ", note: "" })).toMatchObject({ preferred: "一人", variants: "ひとり\n独り" });
  });
});
