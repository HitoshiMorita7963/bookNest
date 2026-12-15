import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "./helpers";
import { createChapter, createProject, createScene, deleteScene } from "@/server/services/novels";
import { linkScenes, sceneMap, unlinkScenes } from "@/server/services/scene-map";

beforeEach(resetDb);

async function story() {
  const p = await createProject(db, { title: "灯台の物語" });
  const c1 = await createChapter(db, p.id, { title: "第1章" });
  const c2 = await createChapter(db, p.id, { title: "第2章" });
  const a = await createScene(db, c1.id, { title: "嵐の夜", summary: "灯台に登る" });
  const b = await createScene(db, c1.id, { title: "翌朝" });
  const c = await createScene(db, c2.id, { title: "旅立ち" });
  return { p, a, b, c };
}

describe("プロットのマップ（シーン同士のつながり）", () => {
  it("シーンを本文の順番（章をまたぐ）に並べ、足したつながりを返す", async () => {
    const { p, a, b, c } = await story();
    await linkScenes(db, { fromId: a.id, toId: c.id, kind: "伏線", note: " 灯台の鍵 " });
    const m = await sceneMap(db, p.id);
    expect(m.nodes.map((n) => [n.title, n.order, n.chapterIndex])).toEqual([
      ["嵐の夜", 0, 0],
      ["翌朝", 1, 0],
      ["旅立ち", 2, 1],
    ]);
    expect(m.nodes[0].summary).toBe("灯台に登る");
    expect(m.links).toEqual([{ id: expect.any(String), fromId: a.id, toId: c.id, kind: "伏線", note: "灯台の鍵" }]);
    expect(b.id).toBeTruthy();
  });

  it("向きか種類が違えば別のつながり、どちらも同じならメモを書き換える。外す・シーンを消すと消える", async () => {
    const { p, a, c } = await story();
    await linkScenes(db, { fromId: a.id, toId: c.id, kind: "伏線", note: "鍵" });
    await linkScenes(db, { fromId: a.id, toId: c.id, kind: "伏線", note: "手紙" });
    await linkScenes(db, { fromId: a.id, toId: c.id, kind: "原因" });
    await linkScenes(db, { fromId: c.id, toId: a.id, kind: "回想" });
    let m = await sceneMap(db, p.id);
    const rows = () => m.links.map((l) => [l.fromId, l.toId, l.kind, l.note]);
    expect(rows()).toEqual([
      [a.id, c.id, "伏線", "手紙"],
      [a.id, c.id, "原因", null],
      [c.id, a.id, "回想", null],
    ]);

    await unlinkScenes(db, m.links[0].id);
    m = await sceneMap(db, p.id);
    expect(rows().map((r) => r[2])).toEqual(["原因", "回想"]);

    await deleteScene(db, c.id);
    m = await sceneMap(db, p.id);
    expect(m.links).toEqual([]);
  });

  it("同じシーンどうし・別の作品のシーンとはつなげない", async () => {
    const { a } = await story();
    const other = await createProject(db, { title: "別の作品" });
    const oc = await createChapter(db, other.id, { title: "序" });
    const os = await createScene(db, oc.id, { title: "よそのシーン" });
    await expect(linkScenes(db, { fromId: a.id, toId: a.id })).rejects.toThrow("同じシーン");
    await expect(linkScenes(db, { fromId: a.id, toId: os.id })).rejects.toThrow("別の作品");
    await expect(linkScenes(db, { fromId: a.id, toId: "missing" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
