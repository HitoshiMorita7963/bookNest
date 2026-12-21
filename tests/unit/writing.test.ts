import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { listSnapshots, projectToc, saveSceneContent, saveSnapshot, sceneForWriting, setSceneStatus, shouldSnapshot, SNAPSHOT_KEEP_AUTO, addSnapshot } from "@/server/services/writing";
import { diffStats, diffText } from "@/lib/text-diff";
import { updateScene } from "@/server/services/novels";

beforeEach(resetDb);

async function project() {
  const p = await db.novelProject.create({ data: { title: "灯台の物語" } });
  const c1 = await db.chapter.create({ data: { projectId: p.id, title: "第1章", position: 0 } });
  const c2 = await db.chapter.create({ data: { projectId: p.id, title: "第2章", position: 1 } });
  const a = await db.scene.create({ data: { chapterId: c1.id, title: "a", position: 0, content: "　|灯台《とうだい》の夜。" } });
  const b = await db.scene.create({ data: { chapterId: c1.id, title: "b", position: 1 } });
  const c = await db.scene.create({ data: { chapterId: c2.id, title: "c", position: 0, content: "朝。" } });
  return { p, a, b, c };
}

describe("writing", () => {
  it("lists the table of contents with character counts and where to resume", async () => {
    const { p, c } = await project();
    const toc = await projectToc(db, p.id, 40);
    expect(toc.chapters.map((ch) => [ch.title, ch.chars, ch.scenes.map((s) => [s.title, s.chars])])).toEqual([
      ["第1章", 5, [["a", 5], ["b", 0]]],
      ["第2章", 2, [["c", 2]]],
    ]);
    expect([toc.totalChars, toc.totalLines, toc.sceneCount]).toEqual([7, 2, 3]);
    expect(toc.chapters.map((ch) => ch.lines)).toEqual([1, 1]);
    // 最後に更新した、本文のあるシーンから続きを書く
    expect(toc.resume?.id).toBe(c.id);
  });

  it("starts from the first scene when nothing is written yet, and handles an empty project", async () => {
    const p = await db.novelProject.create({ data: { title: "空" } });
    expect((await projectToc(db, p.id, 40)).resume).toBeNull();
    const ch = await db.chapter.create({ data: { projectId: p.id, title: "一" } });
    const s = await db.scene.create({ data: { chapterId: ch.id, title: "最初" } });
    expect((await projectToc(db, p.id, 40)).resume?.id).toBe(s.id);
  });

  it("finds the previous and next scenes across chapters", async () => {
    const { a, b, c } = await project();
    const mid = await sceneForWriting(db, b.id);
    expect([mid?.prev?.id, mid?.next?.id, mid?.next?.chapterTitle]).toEqual([a.id, c.id, "第2章"]);
    expect((await sceneForWriting(db, a.id))?.prev).toBeNull();
    // ほかのシーンの行数：a は1行、c は1行
    expect(mid?.otherLines).toEqual({ "40x40": 2, "40x30": 2, "20x20": 2 });
    expect((await sceneForWriting(db, a.id))?.otherLines["20x20"]).toBe(1);
    expect((await sceneForWriting(db, c.id))?.next).toBeNull();
    expect(await sceneForWriting(db, "nope")).toBeNull();
  });

  it("saves the body, keeping the indent, and refuses to overwrite a newer version unless forced", async () => {
    const { b } = await project();
    const base = b.updatedAt.toISOString();
    const first = await saveSceneContent(db, b.id, { content: "\n　書き出し。  ", baseUpdatedAt: base });
    expect(first.ok).toBe(true);
    expect((await db.scene.findUniqueOrThrow({ where: { id: b.id } })).content).toBe("　書き出し。");

    // 古い基準のまま別の内容を送る（別の端末で開いたままだった画面など）→ 衝突
    const stale = await saveSceneContent(db, b.id, { content: "古い画面の文章", baseUpdatedAt: base });
    expect(stale).toMatchObject({ ok: false, conflict: true, content: "　書き出し。" });
    // 同じ内容なら衝突にしない
    expect((await saveSceneContent(db, b.id, { content: "　書き出し。", baseUpdatedAt: base })).ok).toBe(true);
    // 上書きを選んだとき
    expect((await saveSceneContent(db, b.id, { content: "古い画面の文章", baseUpdatedAt: base, force: true })).ok).toBe(true);
    expect((await db.scene.findUniqueOrThrow({ where: { id: b.id } })).content).toBe("古い画面の文章");
    // 空にすると本文なし
    await saveSceneContent(db, b.id, { content: "  ", force: true });
    expect((await db.scene.findUniqueOrThrow({ where: { id: b.id } })).content).toBeNull();
  });

  it("keeps the body when the scene's name or summary is edited", async () => {
    const { a } = await project();
    await updateScene(db, a.id, { title: "a（改題）", summary: "灯台の夜", status: "DRAFT" });
    const got = await db.scene.findUniqueOrThrow({ where: { id: a.id } });
    expect([got.title, got.content]).toEqual(["a（改題）", "　|灯台《とうだい》の夜。"]);
  });

  it("changes the status and rejects an unknown one", async () => {
    const { a } = await project();
    await setSceneStatus(db, a.id, "REVISED");
    expect((await db.scene.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("REVISED");
    await expect(setSceneStatus(db, a.id, "BOGUS")).rejects.toThrow();
  });
});

describe("snapshots", () => {
  it("keeps the old body when saving after a while, after a big delete, or before overwriting", async () => {
    const { a } = await project();
    // 版がまだなければ、最初の保存で前の本文を残す
    await saveSceneContent(db, a.id, { content: "　灯台の夜。風。" });
    // 続けて保存しても、30分たつまでは残さない
    await saveSceneContent(db, a.id, { content: "　灯台の夜。風が吹く。" });
    let snaps = await db.sceneSnapshot.findMany({ where: { sceneId: a.id }, orderBy: { createdAt: "asc" } });
    expect(snaps.map((x) => [x.content, x.kind])).toEqual([["　|灯台《とうだい》の夜。", "auto"]]);
    // 上書きの前は残す
    await saveSceneContent(db, a.id, { content: "別の端末の本文", force: true });
    snaps = await db.sceneSnapshot.findMany({ where: { sceneId: a.id }, orderBy: { createdAt: "asc" } });
    expect(snaps.map((x) => [x.content, x.label])).toEqual([
      ["　|灯台《とうだい》の夜。", null],
      ["　灯台の夜。風が吹く。", "上書きする前"],
    ]);
    // 手で残す
    await saveSnapshot(db, a.id, " 第一稿 ");
    expect((await listSnapshots(db, a.id))[0]).toMatchObject({ kind: "manual", label: "第一稿", chars: 7 });
  });

  it("decides when to keep a version", () => {
    const now = new Date("2026-12-21T12:00:00Z");
    const recent = new Date("2026-12-21T11:50:00Z");
    const old = new Date("2026-12-21T11:00:00Z");
    expect(shouldSnapshot("", "a", null, now, false)).toBe(false);
    expect(shouldSnapshot("a", "a", null, now, true)).toBe(false);
    expect(shouldSnapshot("a", "b", null, now, false)).toBe(true);
    expect(shouldSnapshot("a", "b", recent, now, false)).toBe(false);
    expect(shouldSnapshot("a", "b", old, now, false)).toBe(true);
    expect(shouldSnapshot("a", "b", recent, now, true)).toBe(true);
    expect(shouldSnapshot("あ".repeat(300), "あ".repeat(50), recent, now, false)).toBe(true);
  });

  it("keeps only the newest automatic versions, and never drops the ones kept by hand", async () => {
    const { a } = await project();
    await saveSnapshot(db, a.id, "手");
    for (let i = 0; i < SNAPSHOT_KEEP_AUTO + 3; i++) await addSnapshot(db, a.id, `本文${i}`, "auto");
    const rows = await db.sceneSnapshot.findMany({ where: { sceneId: a.id } });
    expect(rows.filter((r) => r.kind === "auto")).toHaveLength(SNAPSHOT_KEEP_AUTO);
    expect(rows.filter((r) => r.kind === "manual")).toHaveLength(1);
    expect(rows.some((r) => r.content === "本文0")).toBe(false);
  });

  it("refuses to keep an empty body", async () => {
    const { b } = await project();
    await expect(saveSnapshot(db, b.id, null)).rejects.toThrow("本文がまだない");
  });
});

describe("text diff", () => {
  const join = (parts: { op: string; text: string }[], keep: string) => parts.filter((p) => p.op === "same" || p.op === keep).map((p) => p.text).join("");
  it("rebuilds both texts and marks rewritten words inside a paragraph", () => {
    const a = "　灯台の夜。\n　風が吹いた。\n　朝が来た。";
    const b = "　灯台の夜。\n　強い風が吹いた。\n　朝が来た。\n　鳥が鳴く。";
    const parts = diffText(a, b);
    expect(join(parts, "del")).toBe(a);
    expect(join(parts, "add")).toBe(b);
    expect(parts.filter((p) => p.op === "add").map((p) => p.text)).toEqual(["強い", "\n　鳥が鳴く。"]);
    expect(diffStats(parts)).toEqual({ added: 8, removed: 0 });
  });
  it("handles removed paragraphs and empty texts", () => {
    for (const [a, b] of [
      ["一\n二\n三", "一\n三"],
      ["", "あ"],
      ["あ", ""],
      ["同じ", "同じ"],
    ]) {
      const parts = diffText(a, b);
      expect(join(parts, "del")).toBe(a);
      expect(join(parts, "add")).toBe(b);
    }
    expect(diffStats(diffText("一\n二\n三", "一\n三"))).toEqual({ added: 0, removed: 1 });
  });
});
