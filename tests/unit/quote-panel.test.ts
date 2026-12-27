import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { joinKinds, parseKinds } from "@/lib/quote-kinds";
import { findSimilar } from "@/lib/similar-text";
import { changeQuoteKinds, createQuote, listQuotes, updateQuote } from "@/server/services/quotes";
import { panelQuotes, similarQuotes, unlinkSceneQuote } from "@/server/services/quote-panel";
import { createLink } from "@/server/services/creative";

beforeEach(resetDb);

describe("quote kinds", () => {
  it("stores kinds in a fixed order and ignores unknown values", () => {
    expect(joinKinds(["心情", "情景", "x"])).toBe("|情景|心情|");
    expect(joinKinds([])).toBe("");
    expect(parseKinds("|情景|心情|")).toEqual(["情景", "心情"]);
    expect(parseKinds("")).toEqual([]);
  });

  it("filters by kind, and keeps kinds when an update does not mention them", async () => {
    const a = await createQuote(db, { text: "雪が降る", kinds: ["心情", "情景"] });
    const b = await createQuote(db, { text: "「寒いね」" });
    expect((await listQuotes(db, { kind: "情景" })).items.map((x) => x.id)).toEqual([a.id]);
    expect((await listQuotes(db, { kind: "none" })).items.map((x) => x.id)).toEqual([b.id]);
    expect((await updateQuote(db, a.id, { text: "雪が降った" })).kinds).toBe("|情景|心情|");
    expect((await updateQuote(db, a.id, { text: "雪が降った", kinds: [] })).kinds).toBe("");
  });

  it("adds and removes one kind in bulk without touching the others", async () => {
    const a = await createQuote(db, { text: "a", kinds: ["情景"] });
    const b = await createQuote(db, { text: "b" });
    const kinds = async () => [(await db.quote.findUniqueOrThrow({ where: { id: a.id } })).kinds, (await db.quote.findUniqueOrThrow({ where: { id: b.id } })).kinds];
    expect(await changeQuoteKinds(db, [a.id, b.id], "比喩", true)).toEqual({ changed: 2 });
    expect(await kinds()).toEqual(["|情景|比喩|", "|比喩|"]);
    expect(await changeQuoteKinds(db, [a.id, b.id], "情景", true)).toEqual({ changed: 1 });
    expect(await changeQuoteKinds(db, [a.id, b.id], "比喩", false)).toEqual({ changed: 2 });
    expect(await kinds()).toEqual(["|情景|", "|情景|"]);
  });
});

describe("phrases beside the manuscript", () => {
  it("narrows by scope, kind and words, and links to the scene", async () => {
    const p = await db.novelProject.create({ data: { title: "灯台" } });
    const ch = await db.chapter.create({ data: { projectId: p.id, title: "第1章" } });
    const s = await db.scene.create({ data: { chapterId: ch.id, title: "朝", content: "　言えなかった言葉だけが、先に歩いていく。" } });
    const s2 = await db.scene.create({ data: { chapterId: ch.id, title: "夜" } });
    const a = await createQuote(db, { text: "言えなかった言葉だけが先に歩いていった", kinds: ["心情"], tags: ["別れ"] });
    const b = await createQuote(db, { text: "海が先に目を覚ます", kinds: ["情景"], isFavorite: true });
    await createLink(db, { source: { kind: "quote", id: a.id }, target: { kind: "scene", id: s.id }, purpose: "雰囲気" });
    await createLink(db, { source: { kind: "quote", id: b.id }, target: { kind: "scene", id: s2.id } });
    const ids = async (q: Parameters<typeof panelQuotes>[2]) => (await panelQuotes(db, s.id, q)).items.map((x) => x.id).sort();
    expect(await ids({ scope: "scene" })).toEqual([a.id]);
    expect(await ids({ scope: "project" })).toEqual([a.id, b.id].sort());
    expect(await ids({ scope: "favorite" })).toEqual([b.id]);
    expect(await ids({ scope: "all", kind: "心情" })).toEqual([a.id]);
    expect(await ids({ scope: "all", q: "別れ" })).toEqual([a.id]);
    expect((await panelQuotes(db, s.id, { scope: "project" })).items.find((x) => x.id === b.id)?.linked).toBe(false);

    expect(await similarQuotes(db, s.content!)).toMatchObject([{ id: a.id, text: "言えなかった言葉だけが、先に歩いてい" }]);
    expect(await unlinkSceneQuote(db, s.id, a.id)).toEqual({ purpose: "雰囲気" });
    expect(await ids({ scope: "scene" })).toEqual([]);
    expect(await ids({ scope: "project" })).toEqual([b.id]);
  });

  it("finds the longest shared run, ignoring marks, and stays quiet below the limit", () => {
    const hits = findSimilar("前置き。あいう、えおかきくけこさし。", [{ text: "あいうえおかきくけこさしす" }, { text: "かきくけこさし" }]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ length: 12, start: 4, end: 17 });
    expect(findSimilar("", [{ text: "あいうえおかきくけこ" }])).toEqual([]);
  });
});
