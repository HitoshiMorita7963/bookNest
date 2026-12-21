/**
 * CharacterSheetService：作品の人物と人物の関係を、Excel・CSV で書き出し・取り込む（lib/character-sheet.ts）
 * - Excel は「人物」「関係」のシートだけを読み、1回でまとめて保存する。CSV は「人物」の表として読む
 * - 同じ名前の人物は、書いてあるセルだけ上書きする。新しい人物は最後に足す。表にない人物・関係は消さない
 * - 関係の人物は、作品の人物か「人物」シートの名前。どちらにもいなければ、その行だけ飛ばす
 * - 名前などがわからない行があれば何も保存しない
 */
import ExcelJS from "exceljs";
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import {
  CHARACTER_SHEET_COLUMNS,
  CHARACTER_SHEET_NAME,
  RELATION_SHEET_COLUMNS,
  RELATION_SHEET_NAME,
  normName,
  parseCharacterRows,
  parseRelationRows,
  type CharacterField,
} from "@/lib/character-sheet";
import { parseCsv, type SheetIssue } from "@/lib/plot-sheet";
import { PLOT_FILE_MAX_BYTES, decodeText, sheetRows } from "./plot-sheet";
import type { Sheet } from "./workbook";

type Count = { created: number; updated: number };
type Issue = SheetIssue & { sheet?: string };
export interface CharacterFileResult {
  characters: Count;
  relations: Count;
  sheets: string[];
  ignored: string[];
  errors: Issue[];
  warnings: Issue[];
}

/* ---------------- 書き出す ---------------- */

export async function characterSheets(db: Db, projectId: string): Promise<Sheet[]> {
  const [chars, rels] = await Promise.all([
    db.character.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    db.characterRelationship.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, include: { from: { select: { name: true } }, to: { select: { name: true } } } }),
  ]);
  return [
    {
      name: CHARACTER_SHEET_NAME,
      headers: CHARACTER_SHEET_COLUMNS.map((c) => c.header),
      widths: CHARACTER_SHEET_COLUMNS.map((c) => c.width),
      rows: chars.map((c) => CHARACTER_SHEET_COLUMNS.map((col) => (col.key === "name" ? c.name : (c[col.key] ?? null)))),
    },
    {
      name: RELATION_SHEET_NAME,
      headers: RELATION_SHEET_COLUMNS.map((c) => c.header),
      widths: RELATION_SHEET_COLUMNS.map((c) => c.width),
      rows: rels.map((r) => [r.from.name, r.to.name, r.label, r.notes]),
    },
    {
      name: "説明",
      headers: ["項目", "説明"],
      widths: [20, 80],
      rows: [
        ["（全体）", `取り込むのは「${CHARACTER_SHEET_NAME}」と「${RELATION_SHEET_NAME}」のシートだけです。シート名は変えないでください`],
        ["（全体）", "空のセルは今のまま。書いてあるセルだけ上書きします。表にない人物・関係は消えません"],
        [CHARACTER_SHEET_NAME, "1行＝1人。名前が同じ人物は更新し、新しい名前は最後に足します"],
        ...CHARACTER_SHEET_COLUMNS.filter((c) => c.help).map((c) => [`${CHARACTER_SHEET_NAME}：${c.header}`, c.help]),
        [RELATION_SHEET_NAME, "1行＝1本の関係（人物 → 相手）。人物・相手・関係が同じ行はメモを更新します"],
        ...RELATION_SHEET_COLUMNS.filter((c) => c.help).map((c) => [`${RELATION_SHEET_NAME}：${c.header}`, c.help]),
      ],
    },
  ];
}

/* ---------------- ファイルを読む ---------------- */

export async function readCharacterFile(buf: Buffer, filename: string) {
  if (buf.length > PLOT_FILE_MAX_BYTES) throw new AppError("ファイルが大きすぎます（5MBまで）", "VALIDATION");
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (isZip || /\.xlsx$/i.test(filename)) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
    } catch {
      throw new AppError("Excel ファイルを開けませんでした（.xlsx で保存してください）", "VALIDATION");
    }
    const find = (name: string) => wb.worksheets.find((w) => w.name === name) ?? null;
    const chars = find(CHARACTER_SHEET_NAME);
    const rels = find(RELATION_SHEET_NAME);
    const names = wb.worksheets.map((w) => w.name);
    if (!chars && !rels) {
      const list = names.slice(0, 5).map((n) => `「${n}」`).join("");
      throw new AppError(`「${CHARACTER_SHEET_NAME}」「${RELATION_SHEET_NAME}」という名前のシートがないので、取り込めません${list ? `（今のシート：${list}${names.length > 5 ? " など" : ""}）` : ""}`, "VALIDATION");
    }
    const used = [chars, rels].flatMap((w) => (w ? [w.name] : []));
    return { chars: chars && sheetRows(chars), rels: rels && sheetRows(rels), sheets: used, ignored: names.filter((n) => !used.includes(n)) };
  }
  if (/\.xls$/i.test(filename)) throw new AppError("古い Excel 形式（.xls）は読めません。.xlsx か CSV で保存してください", "VALIDATION");
  return { chars: parseCsv(decodeText(buf)), rels: null, sheets: [], ignored: [] };
}

/* ---------------- 取り込む ---------------- */

export async function importCharacterFile(db: Db, projectId: string, file: { buf: Buffer; name: string }, opts: { dryRun?: boolean } = {}): Promise<CharacterFileResult> {
  const project = await db.novelProject.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!project) throw new NotFoundError("作品");
  const rows = await readCharacterFile(file.buf, file.name);
  const chars = rows.chars ? parseCharacterRows(rows.chars) : { characters: [], errors: [], warnings: [] };
  const rels = rows.rels ? parseRelationRows(rows.rels) : { relations: [], errors: [], warnings: [] };
  const tag = (xs: SheetIssue[], sheet: string): Issue[] => xs.map((x) => (rows.sheets.length ? { ...x, sheet } : x));
  const result: CharacterFileResult = {
    characters: { created: 0, updated: 0 },
    relations: { created: 0, updated: 0 },
    sheets: rows.sheets,
    ignored: rows.ignored,
    errors: [...tag(chars.errors, CHARACTER_SHEET_NAME), ...tag(rels.errors, RELATION_SHEET_NAME)],
    warnings: [...tag(chars.warnings, CHARACTER_SHEET_NAME), ...tag(rels.warnings, RELATION_SHEET_NAME)],
  };

  const existing = await db.character.findMany({ where: { projectId }, select: { id: true, name: true, position: true } });
  const byName = new Map(existing.map((c) => [normName(c.name), c.id]));
  for (const c of chars.characters) result.characters[byName.has(normName(c.name)) ? "updated" : "created"]++;

  // 関係：人物は作品か表のどちらかにいること
  const known = new Set([...byName.keys(), ...chars.characters.map((c) => normName(c.name))]);
  const relations = rels.relations.filter((r) => {
    const lost = [r.from, r.to].filter((n) => !known.has(normName(n)));
    if (lost.length) result.warnings.push({ row: r.row, sheet: rows.sheets.length ? RELATION_SHEET_NAME : undefined, message: `${lost.map((n) => `「${n}」`).join("")}は作品の人物にいないので、この関係は飛ばします` });
    return !lost.length;
  });
  const oldRels = await db.characterRelationship.findMany({ where: { projectId }, select: { id: true, fromId: true, toId: true, label: true } });
  const sameRel = (fromId: string, toId: string, label: string) => oldRels.find((o) => o.fromId === fromId && o.toId === toId && o.label === label);
  for (const r of relations) {
    const f = byName.get(normName(r.from));
    const t = byName.get(normName(r.to));
    result.relations[f && t && sameRel(f, t, r.label) ? "updated" : "created"]++;
  }

  if (opts.dryRun) return result;
  if (result.errors.length) throw new AppError(`取り込めない行があります（${result.errors.length}件）。表を直して、もう一度取り込んでください`, "VALIDATION");

  await db.$transaction(async (tx) => {
    let position = existing.reduce((m, c) => Math.max(m, c.position + 1), 0);
    for (const c of chars.characters) {
      const id = byName.get(normName(c.name));
      const fields = c.fields as Partial<Record<CharacterField, string>>;
      if (id) {
        if (Object.keys(fields).length) await tx.character.update({ where: { id }, data: fields });
      } else {
        const made = await tx.character.create({ data: { projectId, name: c.name, position: position++, ...fields } });
        byName.set(normName(c.name), made.id);
      }
    }
    for (const r of relations) {
      const fromId = byName.get(normName(r.from))!;
      const toId = byName.get(normName(r.to))!;
      const same = sameRel(fromId, toId, r.label);
      if (same) {
        if (r.notes !== undefined) await tx.characterRelationship.update({ where: { id: same.id }, data: { notes: r.notes } });
      } else await tx.characterRelationship.create({ data: { projectId, fromId, toId, label: r.label, notes: r.notes ?? null } });
    }
  });
  return result;
}
