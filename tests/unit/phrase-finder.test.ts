import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, resetDb } from "./helpers";

// AI には実際には問い合わせず、渡したプロンプトを記録して決まった番号を返す
const calls: string[] = [];
let reply: (prompt: string) => { no: number; score: number; reason: string }[] = () => [];
vi.mock("@/server/ai/provider", () => ({
  getProvider: () => ({
    json: async (opts: { prompt: string }) => {
      calls.push(opts.prompt);
      return { picks: reply(opts.prompt) };
    },
  }),
}));

const { findPhrases } = await import("@/server/ai/phrase-finder");
const { panelQuotes } = await import("@/server/services/quote-panel");

beforeEach(async () => {
  await resetDb();
  calls.length = 0;
  reply = () => [];
});

async function setup() {
  const p = await db.novelProject.create({ data: { title: "灯台" } });
  const ch = await db.chapter.create({ data: { projectId: p.id, title: "第1章" } });
  const s = await db.scene.create({ data: { chapterId: ch.id, title: "駅の別れ" } });
  const novel = await db.book.create({ data: { title: "冬の時刻表", genre: "小説" } });
  const biz = await db.book.create({ data: { title: "会議術", genre: "ビジネス書" } });
  const a = await db.quote.create({ data: { text: "切符を裏返す。また戻す。", bookId: novel.id, createdAt: new Date(2026, 0, 2) } });
  const b = await db.quote.create({ data: { text: "海が先に目を覚ます。", bookId: novel.id, createdAt: new Date(2026, 0, 1) } });
  const c = await db.quote.create({ data: { text: "会議は短く。", bookId: biz.id, createdAt: new Date(2026, 0, 3) } });
  return { s, a, b, c };
}
const input = { wish: "別れの寂しさ", before: "　ベルが鳴った。", after: "" };

describe("AI phrase finder", () => {
  it("sends only the chosen range, and shows saved phrases for valid numbers, best first", async () => {
    const { s, a, b } = await setup();
    reply = () => [
      { no: 2, score: 3, reason: "町の描写" },
      { no: 1, score: 5, reason: "動作で落ち着かなさを出す" },
      { no: 1, score: 5, reason: "重複" },
      { no: 99, score: 5, reason: "ない番号" },
    ];
    const r = await findPhrases(db, s.id, { ...input, scope: "novel" });
    expect(r.items.map((x) => [x.id, x.text, x.reason])).toEqual([
      [a.id, "切符を裏返す。また戻す。", "動作で落ち着かなさを出す"],
      [b.id, "海が先に目を覚ます。", "町の描写"],
    ]);
    expect([r.searched, r.skipped]).toEqual([2, 0]);
    for (const part of ["別れの寂しさ", "駅の別れ", "ベルが鳴った", "『冬の時刻表』"]) expect(calls[0]).toContain(part);
    expect(calls[0]).not.toContain("会議は短く");
  });

  it("needs something to go by, and does not ask the AI when there is nothing to search", async () => {
    const { s } = await setup();
    await expect(findPhrases(db, s.id, { wish: " ", before: "", after: "\n", scope: "all" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await findPhrases(db, s.id, { ...input, scope: "favorite" })).toEqual({ items: [], searched: 0, skipped: 0 });
    expect(calls).toHaveLength(0);
  });

  it("splits many phrases into several requests, and tells how many were left out", async () => {
    const { s } = await setup();
    await db.quote.createMany({ data: Array.from({ length: 1200 }, (_, i) => ({ text: `${i}`.padEnd(400, "あ") })) });
    // 分けたあとも番号は通し番号
    reply = (prompt) => [{ no: Number(prompt.match(/\n(\d+)\. /)![1]), score: 4, reason: "" }];
    const r = await findPhrases(db, s.id, { ...input, scope: "all" });
    expect(calls).toHaveLength(5);
    expect(r.items).toHaveLength(5);
    expect(r.searched + r.skipped).toBe(1203);
    expect(r.skipped).toBeGreaterThan(0);
  });

  it("starts the panel from phrases of novels", async () => {
    const { s, a, b } = await setup();
    expect((await panelQuotes(db, s.id, { scope: "novel" })).items.map((x) => x.id)).toEqual([a.id, b.id]);
  });
});
