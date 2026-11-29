import type { Prisma } from "@prisma/client";
import type { Db } from "@/lib/db";
import { knowledgeInputSchema, type KnowledgeInput } from "@/lib/validators";
import { AppError, NotFoundError } from "@/lib/errors";
import { cleanupOrphans, upsertTags } from "./books";

export const knowledgeListInclude = {
  tags: { include: { tag: true } },
  books: { include: { book: { select: { id: true, title: true, coverImage: true } } } },
  _count: { select: { quotes: true, linksFrom: true, linksTo: true } },
} satisfies Prisma.KnowledgeNoteInclude;

export async function createKnowledge(db: Db, input: KnowledgeInput, opts: { isSample?: boolean } = {}) {
  const data = knowledgeInputSchema.parse(input);
  return db.$transaction(async (tx) => {
    const tagIds = await upsertTags(tx, data.tags);
    const bookIds = data.bookIds.length ? (await tx.book.findMany({ where: { id: { in: data.bookIds } }, select: { id: true } })).map((b) => b.id) : [];
    const quoteIds = data.quoteIds.length ? (await tx.quote.findMany({ where: { id: { in: data.quoteIds } }, select: { id: true } })).map((q) => q.id) : [];
    return tx.knowledgeNote.create({
      data: {
        title: data.title,
        content: data.content,
        category: data.category,
        isSample: opts.isSample ?? false,
        tags: { create: tagIds.map((tagId) => ({ tagId })) },
        books: { create: bookIds.map((bookId) => ({ bookId })) },
        quotes: { create: quoteIds.map((quoteId) => ({ quoteId })) },
      },
    });
  });
}

export async function updateKnowledge(db: Db, id: string, input: KnowledgeInput) {
  const data = knowledgeInputSchema.parse(input);
  const current = await db.knowledgeNote.findUnique({ where: { id } });
  if (!current) throw new NotFoundError("知識");
  return db.$transaction(async (tx) => {
    const tagIds = await upsertTags(tx, data.tags);
    await tx.knowledgeTag.deleteMany({ where: { knowledgeId: id } });
    await tx.bookKnowledge.deleteMany({ where: { knowledgeId: id } });
    await tx.quoteKnowledge.deleteMany({ where: { knowledgeId: id } });
    const bookIds = data.bookIds.length ? (await tx.book.findMany({ where: { id: { in: data.bookIds } }, select: { id: true } })).map((b) => b.id) : [];
    const quoteIds = data.quoteIds.length ? (await tx.quote.findMany({ where: { id: { in: data.quoteIds } }, select: { id: true } })).map((q) => q.id) : [];
    const k = await tx.knowledgeNote.update({
      where: { id },
      data: {
        title: data.title,
        content: data.content,
        category: data.category,
        tags: { create: tagIds.map((tagId) => ({ tagId })) },
        books: { create: bookIds.map((bookId) => ({ bookId })) },
        quotes: { create: quoteIds.map((quoteId) => ({ quoteId })) },
      },
    });
    await cleanupOrphans(tx);
    return k;
  });
}

export async function deleteKnowledge(db: Db, id: string) {
  await db.$transaction(async (tx) => {
    await tx.knowledgeNote.delete({ where: { id } });
    await cleanupOrphans(tx);
  });
}

export async function linkKnowledge(db: Db, fromId: string, toId: string, label?: string | null) {
  if (fromId === toId) throw new AppError("同じ知識同士はつなげられません");
  const [a, b] = await Promise.all([db.knowledgeNote.findUnique({ where: { id: fromId } }), db.knowledgeNote.findUnique({ where: { id: toId } })]);
  if (!a || !b) throw new NotFoundError("知識");
  const reverse = await db.knowledgeLink.findUnique({ where: { fromId_toId: { fromId: toId, toId: fromId } } });
  if (reverse) return reverse;
  return db.knowledgeLink.upsert({
    where: { fromId_toId: { fromId, toId } },
    create: { fromId, toId, label: label?.trim().slice(0, 60) || null },
    update: { label: label?.trim().slice(0, 60) || null },
  });
}

export async function unlinkKnowledge(db: Db, a: string, b: string) {
  await db.knowledgeLink.deleteMany({ where: { OR: [{ fromId: a, toId: b }, { fromId: b, toId: a }] } });
}

/**
 * フレーズと知識をあとから関連付ける。フレーズの本も知識の「関連書籍」に加える。
 */
export async function linkQuoteKnowledge(db: Db, quoteId: string, knowledgeId: string) {
  const [quote, k] = await Promise.all([
    db.quote.findUnique({ where: { id: quoteId }, select: { bookId: true } }),
    db.knowledgeNote.findUnique({ where: { id: knowledgeId }, select: { id: true } }),
  ]);
  if (!quote) throw new NotFoundError("フレーズ");
  if (!k) throw new NotFoundError("知識");
  await db.$transaction(async (tx) => {
    await tx.quoteKnowledge.upsert({ where: { quoteId_knowledgeId: { quoteId, knowledgeId } }, create: { quoteId, knowledgeId }, update: {} });
    if (quote.bookId) {
      await tx.bookKnowledge.upsert({ where: { bookId_knowledgeId: { bookId: quote.bookId, knowledgeId } }, create: { bookId: quote.bookId, knowledgeId }, update: {} });
    }
    await tx.knowledgeNote.update({ where: { id: knowledgeId }, data: { updatedAt: new Date() } });
  });
}

/** 本と既存の知識をあとから関連付ける（知識の「関連書籍」に加わる） */
export async function linkBookKnowledge(db: Db, bookId: string, knowledgeId: string) {
  const [book, k] = await Promise.all([
    db.book.findUnique({ where: { id: bookId }, select: { id: true } }),
    db.knowledgeNote.findUnique({ where: { id: knowledgeId }, select: { id: true } }),
  ]);
  if (!book) throw new NotFoundError("本");
  if (!k) throw new NotFoundError("知識");
  await db.$transaction(async (tx) => {
    await tx.bookKnowledge.upsert({ where: { bookId_knowledgeId: { bookId, knowledgeId } }, create: { bookId, knowledgeId }, update: {} });
    await tx.knowledgeNote.update({ where: { id: knowledgeId }, data: { updatedAt: new Date() } });
  });
}

/** 本と知識の関連付けを解除する（この本のフレーズと知識のつながりはそのまま残す） */
export async function unlinkBookKnowledge(db: Db, bookId: string, knowledgeId: string) {
  await db.bookKnowledge.deleteMany({ where: { bookId, knowledgeId } });
}

/** フレーズと知識の関連付けを解除する（関連書籍はそのまま残す） */
export async function unlinkQuoteKnowledge(db: Db, quoteId: string, knowledgeId: string) {
  await db.quoteKnowledge.deleteMany({ where: { quoteId, knowledgeId } });
}

export interface KnowledgeQuery {
  q?: string;
  tag?: string;
  category?: string;
  bookId?: string;
}

export function buildKnowledgeWhere(query: KnowledgeQuery): Prisma.KnowledgeNoteWhereInput {
  const and: Prisma.KnowledgeNoteWhereInput[] = [];
  for (const t of (query.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
    and.push({
      OR: [
        { title: { contains: t } },
        { content: { contains: t } },
        { category: { contains: t } },
        { tags: { some: { tag: { name: { contains: t } } } } },
        { books: { some: { book: { title: { contains: t } } } } },
      ],
    });
  }
  if (query.tag) and.push({ tags: { some: { tag: { name: query.tag } } } });
  if (query.category) and.push({ category: query.category });
  if (query.bookId) and.push({ books: { some: { bookId: query.bookId } } });
  return and.length ? { AND: and } : {};
}

export async function listKnowledge(db: Db, query: KnowledgeQuery = {}) {
  return db.knowledgeNote.findMany({ where: buildKnowledgeWhere(query), include: knowledgeListInclude, orderBy: { updatedAt: "desc" }, take: 300 });
}

export async function getKnowledge(db: Db, id: string) {
  return db.knowledgeNote.findUnique({
    where: { id },
    include: {
      tags: { include: { tag: true } },
      books: { include: { book: { include: { authors: { include: { author: true }, orderBy: { position: "asc" } } } } } },
      quotes: { include: { quote: { include: { tags: { include: { tag: true } }, book: { select: { id: true, title: true } }, knowledge: { include: { knowledge: { select: { id: true, title: true } } } } } } } },
      linksFrom: { include: { to: { select: { id: true, title: true, category: true } } } },
      linksTo: { include: { from: { select: { id: true, title: true, category: true } } } },
    },
  });
}

/**
 * カテゴリ名をまとめて変更する。既にあるカテゴリ名にすると、そのカテゴリに統合される。
 * from に null を渡すと「未分類」の知識が対象。to を空にすると未分類に戻す。
 */
export async function renameKnowledgeCategory(db: Db, from: string | null, to: string) {
  const next = to.normalize("NFKC").trim().slice(0, 60) || null;
  const prev = from?.trim() || null;
  if (prev === next) return { count: 0, ids: [] as string[], merged: false };
  const targets = await db.knowledgeNote.findMany({ where: prev ? { category: prev } : { OR: [{ category: null }, { category: "" }] }, select: { id: true } });
  if (!targets.length) throw new NotFoundError("カテゴリ");
  const merged = next ? (await db.knowledgeNote.count({ where: { category: next } })) > 0 : false;
  const ids = targets.map((t) => t.id);
  await db.knowledgeNote.updateMany({ where: { id: { in: ids } }, data: { category: next } });
  return { count: ids.length, ids, merged };
}

export async function knowledgeFacets(db: Db) {
  const [categories, tags] = await Promise.all([
    db.knowledgeNote.groupBy({ by: ["category"], _count: { _all: true }, where: { category: { not: null } } }),
    db.tag.findMany({ where: { knowledge: { some: {} } }, select: { name: true, _count: { select: { knowledge: true } } }, orderBy: { name: "asc" } }),
  ]);
  // 一覧のカテゴリの並び（件数の多い順）と揃える
  const sorted = categories.map((c) => ({ name: c.category!, count: c._count._all })).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name, "ja"));
  return { categories: sorted, tags };
}

/** 知識マップ用：ノードとエッジ。共通の本で結ばれる暗黙のつながりも含める */
/** 「同じ本」の暗黙のつながりを作るのは、その本から得た知識がこの件数以下のときだけ（多いと線だらけになるため） */
export const IMPLICIT_BOOK_LIMIT = 6;

/** 知識マップ用：ノードとエッジ。少数の知識しかない本で結ばれる暗黙のつながりも含める */
export async function getKnowledgeGraph(db: Db) {
  const notes = await db.knowledgeNote.findMany({
    select: { id: true, title: true, category: true, books: { select: { bookId: true } }, _count: { select: { quotes: true, books: true } } },
  });
  const links = await db.knowledgeLink.findMany({ select: { fromId: true, toId: true, label: true } });
  const explicit = new Set(links.map((l) => [l.fromId, l.toId].sort().join("|")));
  const byBook = new Map<string, string[]>();
  for (const n of notes) for (const b of n.books) byBook.set(b.bookId, [...(byBook.get(b.bookId) ?? []), n.id]);
  const implicit = new Map<string, { fromId: string; toId: string; label: string | null; implicit: true }>();
  for (const ids of byBook.values()) {
    if (ids.length < 2 || ids.length > IMPLICIT_BOOK_LIMIT) continue;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = [ids[i], ids[j]].sort().join("|");
        if (!explicit.has(key) && !implicit.has(key)) implicit.set(key, { fromId: ids[i], toId: ids[j], label: "同じ本", implicit: true });
      }
    }
  }
  return {
    nodes: notes.map((n) => ({ id: n.id, title: n.title, category: n.category?.trim() || null, weight: n._count.books + n._count.quotes })),
    edges: [...links.map((l) => ({ ...l, implicit: false as const })), ...implicit.values()],
  };
}

export async function pickKnowledge(db: Db, q: string) {
  return db.knowledgeNote.findMany({
    where: q ? buildKnowledgeWhere({ q }) : {},
    select: { id: true, title: true, category: true },
    orderBy: { updatedAt: "desc" },
    take: 30,
  });
}

/* ---------------- 知識の統合 ---------------- */

/**
 * 複数の知識を1つにまとめる。from の内容は「■ タイトル」の見出しを付けて into の内容の後ろに足す（文章は失わない）。
 * タグ・本・フレーズ・知識同士のつながり・創作への利用・創作知識の参考・保存したニュースは into に引き継ぎ、重複は作らない。
 * 「ニュースで追う知識」に入っていれば into に置き換える。from は削除する。
 */
export async function mergeKnowledge(db: Db, intoId: string, fromIds: string[], opts: { title?: string; category?: string | null } = {}) {
  const ids = [...new Set(fromIds)].filter((id) => id !== intoId);
  if (!ids.length) throw new AppError("統合する知識を選んでください", "VALIDATION");
  const [into, froms] = await Promise.all([db.knowledgeNote.findUnique({ where: { id: intoId } }), db.knowledgeNote.findMany({ where: { id: { in: ids } } })]);
  if (!into || froms.length !== ids.length) throw new NotFoundError("知識");
  const ordered = ids.map((id) => froms.find((f) => f.id === id)!);
  const sections = ordered.filter((f) => f.content.trim()).map((f) => `――――\n■ ${f.title}\n${f.content.trim()}`);
  const content = [into.content.trim(), ...sections].filter(Boolean).join("\n\n");
  const title = opts.title?.trim() || into.title;

  await db.$transaction(
    async (tx) => {
      await tx.knowledgeNote.update({ where: { id: intoId }, data: { title, content, ...(opts.category !== undefined ? { category: opts.category } : {}) } });
      for (const fromId of ids) {
        // タグ・本・フレーズ（中間テーブル）：into にないものだけ付け替える
        for (const t of await tx.knowledgeTag.findMany({ where: { knowledgeId: fromId } })) {
          await tx.knowledgeTag.upsert({ where: { knowledgeId_tagId: { knowledgeId: intoId, tagId: t.tagId } }, create: { knowledgeId: intoId, tagId: t.tagId }, update: {} });
        }
        for (const b of await tx.bookKnowledge.findMany({ where: { knowledgeId: fromId } })) {
          await tx.bookKnowledge.upsert({ where: { bookId_knowledgeId: { bookId: b.bookId, knowledgeId: intoId } }, create: { bookId: b.bookId, knowledgeId: intoId }, update: {} });
        }
        for (const q of await tx.quoteKnowledge.findMany({ where: { knowledgeId: fromId } })) {
          await tx.quoteKnowledge.upsert({ where: { quoteId_knowledgeId: { quoteId: q.quoteId, knowledgeId: intoId } }, create: { quoteId: q.quoteId, knowledgeId: intoId }, update: {} });
        }
        for (const n of await tx.newsKnowledge.findMany({ where: { knowledgeId: fromId } })) {
          await tx.newsKnowledge.upsert({ where: { newsId_knowledgeId: { newsId: n.newsId, knowledgeId: intoId } }, create: { newsId: n.newsId, knowledgeId: intoId }, update: {} });
        }
        // 知識同士のつながり：統合する知識同士・自分自身へのつながりは作らない
        const links = await tx.knowledgeLink.findMany({ where: { OR: [{ fromId }, { toId: fromId }] } });
        for (const l of links) {
          const other = l.fromId === fromId ? l.toId : l.fromId;
          if (other === intoId || ids.includes(other)) continue;
          const exists = await tx.knowledgeLink.count({ where: { OR: [{ fromId: intoId, toId: other }, { fromId: other, toId: intoId }] } });
          if (!exists) await tx.knowledgeLink.create({ data: l.fromId === fromId ? { fromId: intoId, toId: other, label: l.label } : { fromId: other, toId: intoId, label: l.label } });
        }
        // 創作への利用・創作知識の参考（同じ相手への参考は重複させない）
        await tx.creativeLink.updateMany({ where: { knowledgeId: fromId }, data: { knowledgeId: intoId } });
        for (const r of await tx.creativeKnowledgeReference.findMany({ where: { knowledgeNoteId: fromId } })) {
          const dup = await tx.creativeKnowledgeReference.count({ where: { knowledgeId: r.knowledgeId, knowledgeNoteId: intoId } });
          if (dup) await tx.creativeKnowledgeReference.delete({ where: { id: r.id } });
          else await tx.creativeKnowledgeReference.update({ where: { id: r.id }, data: { knowledgeNoteId: intoId } });
        }
        await tx.knowledgeNote.delete({ where: { id: fromId } });
      }
    },
    { timeout: 120_000 },
  );

  // 「ニュースで追う知識」の付け替え（設定に保存しているので、トランザクションの外で）
  const user = await db.user.findUnique({ where: { id: "me" }, select: { settings: true } });
  if (user) {
    try {
      const s = JSON.parse(user.settings || "{}") as { newsInterestIds?: string[] };
      if (s.newsInterestIds?.some((id) => ids.includes(id))) {
        s.newsInterestIds = [...new Set(s.newsInterestIds.map((id) => (ids.includes(id) ? intoId : id)))];
        await db.user.update({ where: { id: "me" }, data: { settings: JSON.stringify(s) } });
      }
    } catch {
      // 設定が壊れていても統合自体は済んでいる
    }
  }
  return db.knowledgeNote.findUniqueOrThrow({ where: { id: intoId } });
}
