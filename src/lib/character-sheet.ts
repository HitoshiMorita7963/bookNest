/**
 * 人物の表（Excel・CSV）。人物タブで書き出し・取り込みに使う。
 *
 * 「人物」シート（1行＝1人）
 *   名前 | 役割 | 年齢 | 外見 | 性格 | 背景 | 目的 | 葛藤 | 口調 | メモ
 * 「関係」シート（1行＝1本の関係。向きは 人物 → 相手）
 *   人物 | 相手 | 関係 | メモ
 *
 * - 名前（関係は 人物・相手・関係）だけが必須。空のセルは「変えない」。書いてあるセルだけ上書きする
 * - 同じ名前の人物は更新する。表にない人物・関係は消さない
 * - 同じ 人物・相手・関係 の行は、メモを書き換える
 */
import { PLOT_SHEET_MAX_ROWS, normTitle, type SheetIssue } from "@/lib/plot-sheet";

/** 取り込む Excel のシート名。この名前のシートだけを読む */
export const CHARACTER_SHEET_NAME = "人物";
export const RELATION_SHEET_NAME = "関係";

export type CharacterField = "role" | "age" | "appearance" | "personality" | "background" | "goal" | "conflict" | "speechStyle" | "notes";
type CharacterKey = "name" | CharacterField;
type RelationKey = "from" | "to" | "label" | "notes";

/** 入力画面と同じ上限 */
export const CHARACTER_FIELD_MAX: Record<CharacterField, number> = {
  role: 40,
  age: 40,
  appearance: 5000,
  personality: 5000,
  background: 10000,
  goal: 5000,
  conflict: 5000,
  speechStyle: 5000,
  notes: 10000,
};

export const CHARACTER_SHEET_COLUMNS: { key: CharacterKey; header: string; aliases: string[]; width: number; help: string }[] = [
  { key: "name", header: "名前", aliases: ["人物", "氏名", "キャラクター"], width: 14, help: "必須。同じ名前の人物は更新します" },
  { key: "role", header: "役割", aliases: ["立場"], width: 12, help: "主人公・ヒロイン・ライバル など（40字まで）" },
  { key: "age", header: "年齢", aliases: [], width: 8, help: "" },
  { key: "appearance", header: "外見", aliases: ["容姿"], width: 30, help: "" },
  { key: "personality", header: "性格", aliases: [], width: 30, help: "" },
  { key: "background", header: "背景", aliases: ["経歴", "過去"], width: 36, help: "" },
  { key: "goal", header: "目的", aliases: ["目標", "望み"], width: 30, help: "" },
  { key: "conflict", header: "葛藤", aliases: ["弱点"], width: 30, help: "" },
  { key: "speechStyle", header: "口調", aliases: ["話し方", "一人称"], width: 24, help: "" },
  { key: "notes", header: "メモ", aliases: ["備考"], width: 30, help: "" },
];

export const RELATION_SHEET_COLUMNS: { key: RelationKey; header: string; aliases: string[]; width: number; help: string }[] = [
  { key: "from", header: "人物", aliases: ["名前", "から"], width: 14, help: "必須。作品の人物か「人物」シートの名前" },
  { key: "to", header: "相手", aliases: ["へ"], width: 14, help: "必須。作品の人物か「人物」シートの名前" },
  { key: "label", header: "関係", aliases: ["関係性"], width: 14, help: "必須。恋愛・ライバル・幼馴染 など（40字まで）" },
  { key: "notes", header: "メモ", aliases: ["備考"], width: 36, help: "" },
];

export interface CharacterRow {
  name: string;
  row: number;
  /** 書いてあったものだけ */
  fields: Partial<Record<CharacterField, string>>;
}
export interface RelationRow {
  from: string;
  to: string;
  label: string;
  notes?: string;
  row: number;
}
export interface ParsedCharacterSheet {
  characters: CharacterRow[];
  errors: SheetIssue[];
  warnings: SheetIssue[];
}
export interface ParsedRelationSheet {
  relations: RelationRow[];
  errors: SheetIssue[];
  warnings: SheetIssue[];
}

/** 名前の照らし合わせ（空白の違いは同じとみなす） */
export const normName = (s: string) => normTitle(s).replace(/ /g, "");

/** 見出しの行から、列の場所を探す（「性格（長所・短所）」のような説明つきの見出しも読む） */
function headerMap<K extends string>(row: string[], columns: { key: K; header: string; aliases: string[] }[]) {
  const map = new Map<K, number>();
  row.forEach((raw, i) => {
    const h = (raw ?? "").replace(/[（(].*$/, "").replace(/\s/g, "");
    const col = columns.find((c) => c.header === h || c.aliases.includes(h));
    if (col && !map.has(col.key)) map.set(col.key, i);
  });
  return map;
}

/** 表の見出しを探し、本文の行をセルの読み方と一緒に返す（見出しは最初の5行のどこか） */
function body<K extends string>(rows: string[][], columns: { key: K; header: string; aliases: string[] }[], required: K[], out: { errors: SheetIssue[] }) {
  const headIndex = rows.slice(0, 5).findIndex((r) => {
    const m = headerMap(r, columns);
    return required.every((k) => m.has(k));
  });
  if (headIndex < 0) {
    const names = required.map((k) => `「${columns.find((c) => c.key === k)!.header}」`).join("");
    out.errors.push({ row: 1, message: `1行目に${names}の見出しが必要です` });
    return [];
  }
  const cols = headerMap(rows[headIndex], columns);
  const lines = rows.slice(headIndex + 1);
  if (lines.length > PLOT_SHEET_MAX_ROWS) out.errors.push({ row: 0, message: `一度に取り込めるのは${PLOT_SHEET_MAX_ROWS}行までです` });
  return lines.slice(0, PLOT_SHEET_MAX_ROWS).map((r, i) => ({
    row: headIndex + i + 2,
    cell: (k: K) => {
      const idx = cols.get(k);
      return idx === undefined ? "" : (r[idx] ?? "").replace(/\r\n?/g, "\n").trim();
    },
  }));
}

export function parseCharacterRows(rows: string[][]): ParsedCharacterSheet {
  const out: ParsedCharacterSheet = { characters: [], errors: [], warnings: [] };
  for (const { row, cell } of body(rows, CHARACTER_SHEET_COLUMNS, ["name"], out)) {
    if (CHARACTER_SHEET_COLUMNS.every((c) => !cell(c.key))) continue;
    const name = normTitle(cell("name"));
    if (!name) {
      out.errors.push({ row, message: "名前が空です" });
      continue;
    }
    if (name.length > 80) {
      out.errors.push({ row, message: "名前は80字までです" });
      continue;
    }
    let item = out.characters.find((c) => normName(c.name) === normName(name));
    if (item) out.warnings.push({ row, message: `「${name}」が2回あるので、1人にまとめます（同じ列は下の行を使います）` });
    else {
      item = { name, row, fields: {} };
      out.characters.push(item);
    }
    for (const [k, max] of Object.entries(CHARACTER_FIELD_MAX) as [CharacterField, number][]) {
      const v = cell(k);
      if (!v) continue;
      if (v.length > max) out.warnings.push({ row, message: `${CHARACTER_SHEET_COLUMNS.find((c) => c.key === k)!.header}は${max.toLocaleString()}字までなので、後ろを切ります` });
      item.fields[k] = v.slice(0, max);
    }
  }
  return out;
}

export function parseRelationRows(rows: string[][]): ParsedRelationSheet {
  const out: ParsedRelationSheet = { relations: [], errors: [], warnings: [] };
  for (const { row, cell } of body(rows, RELATION_SHEET_COLUMNS, ["from", "to", "label"], out)) {
    if (RELATION_SHEET_COLUMNS.every((c) => !cell(c.key))) continue;
    const from = normTitle(cell("from"));
    const to = normTitle(cell("to"));
    const label = normTitle(cell("label"));
    const missing = [!from && "人物", !to && "相手", !label && "関係"].filter(Boolean);
    if (missing.length) {
      out.errors.push({ row, message: `${missing.join("・")}が空です` });
      continue;
    }
    if (normName(from) === normName(to)) {
      out.warnings.push({ row, message: `「${from}」どうしの関係は登録できないので飛ばします` });
      continue;
    }
    if (label.length > 40) out.warnings.push({ row, message: "関係は40字までなので、後ろを切ります" });
    const notes = cell("notes");
    const rel: RelationRow = { from, to, label: label.slice(0, 40), row, ...(notes ? { notes: notes.slice(0, 2000) } : {}) };
    const same = out.relations.findIndex((r) => normName(r.from) === normName(from) && normName(r.to) === normName(to) && r.label === rel.label);
    if (same >= 0) {
      out.warnings.push({ row, message: `「${from} → ${to}：${rel.label}」が2回あるので、下の行を使います` });
      out.relations[same] = { ...out.relations[same], ...rel, row: out.relations[same].row };
    } else out.relations.push(rel);
  }
  return out;
}
