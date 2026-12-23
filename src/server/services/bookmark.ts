/**
 * しおり：本文の読んだところ。作品ごとに1つ。
 */
import type { Db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { BOOKMARK_ANCHOR_LEN, bookmarkExcerpt, locateBookmark } from "@/lib/bookmark";

export interface BookmarkView {
  sceneId: string;
  sceneTitle: string;
  chapterTitle: string;
  /** 今の本文での位置（書き直しでずれていれば探し直した位置） */
  pos: number;
  anchor: string;
  excerpt: string;
  updatedAt: string;
}

/** シーンの pos 文字目にしおりを置く（作品に前のしおりがあれば置き換える） */
export async function setBookmark(db: Db, sceneId: string, pos: number, anchor: string) {
  const scene = await db.scene.findUnique({ where: { id: sceneId }, select: { chapter: { select: { projectId: true } } } });
  if (!scene) throw new NotFoundError("シーンが見つかりません");
  const projectId = scene.chapter.projectId;
  const data = { sceneId, pos: Math.max(0, Math.floor(pos) || 0), anchor: anchor.slice(0, BOOKMARK_ANCHOR_LEN) };
  await db.sceneBookmark.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
  return { projectId };
}

export async function clearBookmark(db: Db, projectId: string) {
  await db.sceneBookmark.deleteMany({ where: { projectId } });
}

/** 作品のしおり（なければ null） */
export async function projectBookmark(db: Db, projectId: string): Promise<BookmarkView | null> {
  const b = await db.sceneBookmark.findUnique({
    where: { projectId },
    select: { pos: true, anchor: true, updatedAt: true, scene: { select: { id: true, title: true, content: true, chapter: { select: { title: true } } } } },
  });
  if (!b) return null;
  const pos = locateBookmark(b.scene.content ?? "", b.pos, b.anchor);
  return {
    sceneId: b.scene.id,
    sceneTitle: b.scene.title,
    chapterTitle: b.scene.chapter.title,
    pos,
    anchor: b.anchor,
    excerpt: bookmarkExcerpt(b.anchor),
    updatedAt: b.updatedAt.toISOString(),
  };
}

/** シーンが入っている作品のしおり */
export async function projectBookmarkOfScene(db: Db, sceneId: string) {
  const s = await db.scene.findUnique({ where: { id: sceneId }, select: { chapter: { select: { projectId: true } } } });
  return s ? projectBookmark(db, s.chapter.projectId) : null;
}
