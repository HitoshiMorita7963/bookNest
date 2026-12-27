/**
 * 執筆画面の「参考フレーズ」：保存したフレーズから、書く参考になるものを探す。
 */
import type { Prisma } from "@prisma/client";
import type { Db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { parseKinds, type QuoteKind } from "@/lib/quote-kinds";
import { findSimilar } from "@/lib/similar-text";
import { buildQuoteWhere } from "./quotes";

export const PANEL_SCOPES = ["novel", "all", "favorite", "project", "scene"] as const;
export type PanelScope = (typeof PANEL_SCOPES)[number];
const PAGE = 30;

export interface PanelQuote {
  id: string;
  text: string;
  note: string | null;
  source: string;
  kinds: QuoteKind[];
  tags: string[];
  /** このシーンの参考資料になっているか */
  linked: boolean;
}

async function sceneProject(db: Db, sceneId: string) {
  const s = await db.scene.findUnique({ where: { id: sceneId }, select: { chapter: { select: { projectId: true } } } });
  if (!s) throw new NotFoundError("シーン");
  return s.chapter.projectId;
}

export interface PanelFilter {
  scope: PanelScope;
  kind?: string;
  q?: string;
}

/** 範囲・分類・言葉から、探すフレーズの条件を作る */
export async function panelWhere(db: Db, sceneId: string, query: PanelFilter): Promise<{ where: Prisma.QuoteWhereInput }> {
  const projectId = await sceneProject(db, sceneId);
  const and: Prisma.QuoteWhereInput[] = [buildQuoteWhere({ q: query.q, kind: query.kind, favorite: query.scope === "favorite" })];
  if (query.scope === "novel") and.push({ book: { genre: "小説" } });
  if (query.scope === "scene") and.push({ creativeLinks: { some: { sceneId } } });
  if (query.scope === "project") and.push({ creativeLinks: { some: { projectId } } });
  return { where: { AND: and } };
}

export const panelQuoteSelect = (sceneId: string) =>
  ({
    id: true,
    text: true,
    note: true,
    pageNumber: true,
    kinds: true,
    book: { select: { title: true, authors: { orderBy: { position: "asc" }, select: { author: { select: { name: true } } } } } },
    tags: { select: { tag: { select: { name: true } } } },
    creativeLinks: { where: { sceneId }, select: { id: true }, take: 1 },
  }) satisfies Prisma.QuoteSelect;

export function toPanelQuote(r: Prisma.QuoteGetPayload<{ select: ReturnType<typeof panelQuoteSelect> }>): PanelQuote {
  return {
    id: r.id,
    text: r.text,
    note: r.note,
    source: [r.book ? `『${r.book.title}』` : "", r.book?.authors.map((a) => a.author.name).join("、") ?? "", r.pageNumber ? (/^\d+(-\d+)?$/.test(r.pageNumber) ? `p.${r.pageNumber}` : r.pageNumber) : ""].filter(Boolean).join(" "),
    kinds: parseKinds(r.kinds),
    tags: r.tags.map((t) => t.tag.name),
    linked: r.creativeLinks.length > 0,
  };
}

export async function panelQuotes(db: Db, sceneId: string, query: PanelFilter & { page?: number }) {
  const { where } = await panelWhere(db, sceneId, query);
  const take = PAGE * Math.min(20, Math.max(1, Math.floor(query.page ?? 1) || 1));
  const [rows, total] = await Promise.all([
    db.quote.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take, select: panelQuoteSelect(sceneId) }),
    db.quote.count({ where }),
  ]);
  return { items: rows.map(toPanelQuote), total, hasMore: rows.length < total };
}

/** シーンの参考から外す。元に戻せるよう、書いてあった「何のため」を返す */
export async function unlinkSceneQuote(db: Db, sceneId: string, quoteId: string) {
  const links = await db.creativeLink.findMany({ where: { sceneId, quoteId }, select: { purpose: true } });
  await db.creativeLink.deleteMany({ where: { sceneId, quoteId } });
  return { purpose: links.find((l) => l.purpose)?.purpose ?? null };
}

/** 本文に、保存したフレーズと続けて同じところがないか調べる（AI は使わない） */
export async function similarQuotes(db: Db, content: string) {
  const quotes = await db.quote.findMany({ select: { id: true, text: true, book: { select: { title: true } } } });
  return findSimilar(content, quotes)
    .slice(0, 20)
    .map((h) => ({ id: h.item.id, source: h.item.book ? `『${h.item.book.title}』` : "出典なし", start: h.start, end: h.end, length: h.length, text: content.slice(h.start, h.end) }));
}
