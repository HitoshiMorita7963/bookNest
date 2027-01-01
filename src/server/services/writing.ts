/**
 * 執筆：作品の目次と、シーン本文の執筆画面（自動保存）。
 */
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { countChars, countLines } from "@/lib/manuscript";
import { PAGE_FORMATS, PAGE_FORMAT_KEYS, type PageFormat } from "@/lib/page-format";
import { sceneContentSchema } from "@/lib/validators";
import { SCENE_STATUSES } from "@/lib/constants";
import { logWriting } from "./writing-day";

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
export async function saveSceneContent(db: Db, id: string, input: { content: string; baseUpdatedAt?: string | null; force?: boolean; /** 前の保存のあとに貼り付けた字数（書いた字数に入れない） */ copied?: number }): Promise<SaveSceneResult> {
  const { content } = sceneContentSchema.parse({ content: input.content });
  const cur = await db.scene.findUnique({ where: { id }, select: { content: true, updatedAt: true } });
  if (!cur) throw new NotFoundError("シーン");
  if (!input.force && input.baseUpdatedAt && cur.updatedAt.toISOString() !== input.baseUpdatedAt) {
    // 内容が同じなら衝突ではない（同じ文章を2回送った場合など）
    if ((cur.content ?? "") !== (content ?? "")) return { ok: false, conflict: true, content: cur.content ?? "", updatedAt: cur.updatedAt.toISOString() };
  }
  // 前の本文を版として残す（30分ごと・大きく消したとき・別の端末の本文を上書きするとき）
  const old = cur.content ?? "";
  if (old.trim() && old !== (content ?? "")) {
    const last = await db.sceneSnapshot.findFirst({ where: { sceneId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (shouldSnapshot(old, content ?? "", last?.createdAt ?? null, new Date(), !!input.force)) await addSnapshot(db, id, old, "auto", input.force ? "上書きする前" : null);
  }
  const saved = await db.scene.update({ where: { id }, data: { content: content ?? null }, select: { updatedAt: true } });
  await logWriting(db, old, content, new Date(), input.copied && input.copied > 0 ? input.copied : 0);
  return { ok: true, updatedAt: saved.updatedAt.toISOString() };
}

export async function setSceneStatus(db: Db, id: string, status: string) {
  if (!(SCENE_STATUSES as readonly string[]).includes(status)) throw new AppError("状態が正しくありません", "VALIDATION");
  return db.scene.update({ where: { id }, data: { status }, select: { id: true, updatedAt: true } });
}

/* ---------------- 本文の版 ---------------- */

/** 自動で版を残す間隔（前の版からこれだけ経っていれば、保存の前の本文を残す） */
export const SNAPSHOT_EVERY_MS = 30 * 60 * 1000;
/** 一度にこれだけ消したら、時間に関係なく残す（字数） */
export const SNAPSHOT_BIG_DELETE = 200;
/** シーンごとに残す自動の版の数（古いものから消す）。手で残した版は消さない */
export const SNAPSHOT_KEEP_AUTO = 40;
export type SnapshotKind = "auto" | "manual" | "restore";

/** 保存の前に、今の本文を版として残すかどうか */
export function shouldSnapshot(old: string, next: string, last: Date | null, now: Date, force: boolean) {
  if (!old.trim() || old === next) return false;
  if (force) return true;
  if (countChars(old) - countChars(next) >= SNAPSHOT_BIG_DELETE) return true;
  return !last || now.getTime() - last.getTime() >= SNAPSHOT_EVERY_MS;
}

export async function addSnapshot(db: Db, sceneId: string, content: string, kind: SnapshotKind, label: string | null = null) {
  const snap = await db.sceneSnapshot.create({ data: { sceneId, content, chars: countChars(content), kind, label: label?.trim().slice(0, 60) || null } });
  if (kind !== "manual") {
    const old = await db.sceneSnapshot.findMany({ where: { sceneId, kind: { not: "manual" } }, orderBy: { createdAt: "desc" }, skip: SNAPSHOT_KEEP_AUTO, select: { id: true } });
    if (old.length) await db.sceneSnapshot.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }
  return snap;
}

/** 手で版を残す（保存済みの本文を残す。直前と同じ本文なら名前だけ付け直す） */
export async function saveSnapshot(db: Db, sceneId: string, label: string | null) {
  const s = await db.scene.findUnique({ where: { id: sceneId }, select: { content: true } });
  if (!s) throw new NotFoundError("シーン");
  const content = s.content ?? "";
  if (!content.trim()) throw new AppError("本文がまだないので、版を残せません", "VALIDATION");
  return addSnapshot(db, sceneId, content, "manual", label);
}

export async function listSnapshots(db: Db, sceneId: string) {
  return db.sceneSnapshot.findMany({ where: { sceneId }, orderBy: { createdAt: "desc" }, select: { id: true, chars: true, kind: true, label: true, createdAt: true } });
}
export async function getSnapshot(db: Db, id: string) {
  const s = await db.sceneSnapshot.findUnique({ where: { id }, select: { id: true, sceneId: true, content: true, kind: true, label: true, createdAt: true } });
  if (!s) throw new NotFoundError("版");
  return s;
}
export async function deleteSnapshot(db: Db, id: string) {
  await db.sceneSnapshot.deleteMany({ where: { id } });
}
