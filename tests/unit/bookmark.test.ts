import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { bookmarkAnchor, bookmarkExcerpt, lineAt, lineStarts, locateBookmark } from "@/lib/bookmark";
import { bodyLines } from "@/lib/manuscript";
import { clearBookmark, projectBookmark, setBookmark } from "@/server/services/bookmark";

beforeEach(resetDb);

describe("bookmark position", () => {
  const text = "　朝が来た。\n　ハルは窓を開けた。\n\n　海が見えた。";

  it("keeps the position while the text there is unchanged, and finds it again after edits before it", () => {
    const pos = text.indexOf("　海");
    const anchor = bookmarkAnchor(text, pos);
    expect(locateBookmark(text, pos, anchor)).toBe(pos);
    const edited = "　とても静かな朝が来た。\n" + text.slice(text.indexOf("　ハル"));
    expect(locateBookmark(edited, pos, anchor)).toBe(edited.indexOf("　海"));
  });

  it("falls back to the first half of the anchor, then to the old position", () => {
    const pos = text.indexOf("　ハル");
    const anchor = bookmarkAnchor(text, pos);
    const edited = text.replace("窓を開けた。\n\n　海", "窓を閉めた。\n\n　空");
    expect(locateBookmark(edited, pos, anchor)).toBe(edited.indexOf("　ハル"));
    expect(locateBookmark("短い", pos, "まったく違う文章です")).toBe(2);
  });

  it("maps character positions to preview lines, skipping leading blank lines", () => {
    const body = "\n\n" + text;
    const starts = lineStarts(body);
    expect(starts).toHaveLength(bodyLines(body).length);
    expect(body.slice(starts[3])).toBe("　海が見えた。");
    expect(lineAt(starts, body.indexOf("海"))).toBe(3);
    expect(lineAt(starts, 0)).toBe(0);
  });

  it("shows a short excerpt without ruby marks or line breaks", () => {
    expect(bookmarkExcerpt("　|灯台《とうだい》の下で\n　待っていた", 12)).toBe("灯台の下で 待っていた");
    expect(bookmarkExcerpt("　海の|灯台《とう")).toBe("海の灯台");
    expect(bookmarkExcerpt("あいうえおかきくけこさしすせそ", 5)).toBe("あいうえお…");
  });
});

describe("bookmark per project", () => {
  async function scenes() {
    const p = await db.novelProject.create({ data: { title: "灯台" } });
    const ch = await db.chapter.create({ data: { projectId: p.id, title: "第1章" } });
    const a = await db.scene.create({ data: { chapterId: ch.id, title: "朝", content: "　朝が来た。\n　ハルは窓を開けた。" } });
    const b = await db.scene.create({ data: { chapterId: ch.id, title: "海", content: "　海が見えた。", position: 1 } });
    return { p, a, b };
  }

  it("keeps one bookmark per project and moves it when placed again", async () => {
    const { p, a, b } = await scenes();
    await setBookmark(db, a.id, 7, bookmarkAnchor(a.content!, 7));
    expect(await projectBookmark(db, p.id)).toMatchObject({ sceneId: a.id, sceneTitle: "朝", chapterTitle: "第1章", pos: 7, excerpt: "ハルは窓を開けた。" });
    await setBookmark(db, b.id, 0, bookmarkAnchor(b.content!, 0));
    expect(await db.sceneBookmark.count()).toBe(1);
    expect((await projectBookmark(db, p.id))?.sceneId).toBe(b.id);
    await clearBookmark(db, p.id);
    expect(await projectBookmark(db, p.id)).toBeNull();
  });

  it("follows the text after edits, and disappears with the scene", async () => {
    const { p, a } = await scenes();
    await setBookmark(db, a.id, 7, bookmarkAnchor(a.content!, 7));
    await db.scene.update({ where: { id: a.id }, data: { content: "　書き足した一文。\n" + a.content } });
    expect((await projectBookmark(db, p.id))?.pos).toBe(17);
    await db.scene.delete({ where: { id: a.id } });
    expect(await projectBookmark(db, p.id)).toBeNull();
  });
});
