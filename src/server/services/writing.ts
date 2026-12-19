/**
 * 執筆：作品の目次と、シーン本文の執筆画面（自動保存）。
 */
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { countChars, countLines } from "@/lib/manuscript";
import { PAGE_FORMATS, PAGE_FORMAT_KEYS, type PageFormat } from "@/lib/page-format";
import { sceneContentSchema } from "@/lib/validators";
import { SCENE_STATUSES } from "@/lib/constants";

const ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];

export interface TocScene {
  id: string;
  title: string;
  status: string;
  chars: number;
  lines: number;
  updatedAt: Date;
}
export interface TocChapter {
  id: string;
  title: string;
  chars: number;
  /** 1行の字数で折り返した行数（ページ数の換算に使う） */
  lines: number;
  scenes: TocScene[];
}

/** 作品の目次：章ごとのシーンと文字数、最後に書いていたシーン。行数は cols 字で折り返して数える */
export async function projectToc(db: Db, projectId: string, cols: number) {
  const chapters = await db.chapter.findMany({
    where: { projectId },
    orderBy: ORDER,
    select: { id: true, title: true, scenes: { orderBy: ORDER, select: { id: true, title: true, status: true, content: true, updatedAt: true } } },
  });
  const toc: TocChapter[] = chapters.map((c) => {
    const scenes = c.scenes.map((s) => ({ id: s.id, title: s.title, status: s.status, chars: countChars(s.content ?? ""), lines: countLines(s.content ?? "", cols), updatedAt: s.updatedAt }));
    return { id: c.id, title: c.title, chars: scenes.reduce((n, s) => n + s.chars, 0), lines: scenes.reduce((n, s) => n + s.lines, 0), scenes };
  });
  const all = toc.flatMap((c) => c.scenes.map((s) => ({ ...s, chapterTitle: c.title })));
  // 「続きを書く」：本文のあるシーンのうち最後に更新したもの。まだ本文がなければ最初のシーン
  const written = all.filter((s) => s.chars > 0);
  const resume = written.length ? written.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a)) : (all[0] ?? null);
  return { chapters: toc, totalChars: toc.reduce((n, c) => n + c.chars, 0), totalLines: toc.reduce((n, c) => n + c.lines, 0), sceneCount: all.length, resume };
}

/** 執筆画面：シーン本文と、前後のシーン（章をまたいで本文の順に並べたとき） */
export async function sceneForWriting(db: Db, sceneId: string) {
  const s = await db.scene.findUnique({
    where: { id: sceneId },
    select: { id: true, title: true, status: true, content: true, updatedAt: true, chapter: { select: { id: true, title: true, project: { select: { id: true, title: true } } } } },
  });
  if (!s) return null;
  const projectId = s.chapter.project.id;
  const order = await db.chapter.findMany({ where: { projectId }, orderBy: ORDER, select: { title: true, scenes: { orderBy: ORDER, select: { id: true, title: true, content: true } } } });
  const flat = order.flatMap((c) => c.scenes.map((x) => ({ id: x.id, title: x.title, chapterTitle: c.title })));
  // ほかのシーンの行数（作品全体のページ数用）。形を切り替えてもすぐ出せるよう、すべての形の分を数えておく
  const others = order.flatMap((c) => c.scenes).filter((x) => x.id !== s.id);
  const otherLines = Object.fromEntries(PAGE_FORMAT_KEYS.map((k) => [k, others.reduce((n, x) => n + countLines(x.content ?? "", PAGE_FORMATS[k].cols), 0)])) as Record<PageFormat, number>;
  const i = flat.findIndex((x) => x.id === s.id);
  return {
    id: s.id,
    title: s.title,
    status: s.status,
    content: s.content ?? "",
    updatedAt: s.updatedAt,
    chapter: { id: s.chapter.id, title: s.chapter.title },
    project: s.chapter.project,
    otherLines,
    prev: i > 0 ? flat[i - 1] : null,
    next: i >= 0 && i < flat.length - 1 ? flat[i + 1] : null,
  };
}

export type SaveSceneResult = { ok: true; updatedAt: string } | { ok: false; conflict: true; content: string; updatedAt: string };

/**
 * 本文の自動保存。
 * baseUpdatedAt（画面を開いたとき・前回保存したときの更新日時）より後に、別の端末などで本文が更新されていたら保存せずに知らせる。
 * force のときは上書きする。
 */
export async function saveSceneContent(db: Db, id: string, input: { content: string; baseUpdatedAt?: string | null; force?: boolean }): Promise<SaveSceneResult> {
  const { content } = sceneContentSchema.parse({ content: input.content });
  const cur = await db.scene.findUnique({ where: { id }, select: { content: true, updatedAt: true } });
  if (!cur) throw new NotFoundError("シーン");
  if (!input.force && input.baseUpdatedAt && cur.updatedAt.toISOString() !== input.baseUpdatedAt) {
    // 内容が同じなら衝突ではない（同じ文章を2回送った場合など）
    if ((cur.content ?? "") !== (content ?? "")) return { ok: false, conflict: true, content: cur.content ?? "", updatedAt: cur.updatedAt.toISOString() };
  }
  const saved = await db.scene.update({ where: { id }, data: { content: content ?? null }, select: { updatedAt: true } });
  return { ok: true, updatedAt: saved.updatedAt.toISOString() };
}

export async function setSceneStatus(db: Db, id: string, status: string) {
  if (!(SCENE_STATUSES as readonly string[]).includes(status)) throw new AppError("状態が正しくありません", "VALIDATION");
  return db.scene.update({ where: { id }, data: { status }, select: { id: true, updatedAt: true } });
}
