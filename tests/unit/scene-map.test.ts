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

  it("同じ2つのシーンのつながりは1本（逆向きでつなぎ直すと置き換わる）。外す・シーンを消すと消える", async () => {
    const { p, a, c } = await story();
    await linkScenes(db, { fromId: a.id, toId: c.id, kind: "伏線" });
    await linkScenes(db, { fromId: a.id, toId: c.id, kind: "原因" });
    await linkScenes(db, { fromId: c.id, toId: a.id, kind: "回想" });
    let m = await sceneMap(db, p.id);
    expect(m.links.map((l) => [l.fromId, l.toId, l.kind])).toEqual([[c.id, a.id, "回想"]]);

    await unlinkScenes(db, m.links[0].id);
    expect((await sceneMap(db, p.id)).links).toEqual([]);

    await linkScenes(db, { fromId: a.id, toId: c.id });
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
