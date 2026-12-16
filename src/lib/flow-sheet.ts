/**
 * 全体の流れの表（Excel の「メインイベント」シート）。1行＝1つの出来事。
 *
 *   No | 章 | イベント | 起きること | 開示 | 狙い | 状態 | メモ
 *
 * - No は読まない（並びは行の順番）。「イベント」だけが必須
 * - 空のセルは「変えない」。書いてあるセルだけ上書きする
 * - 章・開示・狙い は、全体の流れ（Plot）のメモに見出しつきで入れる（composeFlowNotes）
 */
import { SCENE_STATUSES, SCENE_STATUS_LABEL, type SceneStatus } from "@/lib/constants";
import { PLOT_SHEET_MAX_ROWS, SCENE_STATUS_BY_TEXT, normTitle, type SheetIssue } from "@/lib/plot-sheet";

/** 取り込む Excel のシート名。この名前のシートだけを読む */
export const FLOW_SHEET_NAME = "メインイベント";
/** メモ全体の上限（入力画面と同じ） */
export const FLOW_NOTES_MAX = 10000;

type FlowKey = "no" | "chapter" | "title" | "summary" | "reveal" | "aim" | "status" | "memo";
export const FLOW_SHEET_COLUMNS: { key: FlowKey; header: string; width: number; help: string }[] = [
  { key: "no", header: "No", width: 6, help: "読みません（並びは行の順番）" },
  { key: "chapter", header: "章", width: 20, help: "どの章の出来事か（空でもよい）" },
  { key: "title", header: "イベント", width: 24, help: "出来事の名前（必須）" },
  { key: "summary", header: "起きること", width: 44, help: "" },
  { key: "reveal", header: "開示", width: 40, help: "ここで読者にわかること" },
  { key: "aim", header: "狙い", width: 40, help: "読者にどう思わせるか" },
  { key: "status", header: "状態", width: 8, help: SCENE_STATUSES.map((s) => SCENE_STATUS_LABEL[s]).join("・") },
  { key: "memo", header: "メモ", width: 30, help: "" },
];

/* ---------------- メモの中の 章・開示・狙い ---------------- */

export interface FlowNotes {
  memo: string;
  chapter: string;
  reveal: string;
  aim: string;
}
const SECTION = { 章: "chapter", 開示: "reveal", 狙い: "aim" } as const;

export function parseFlowNotes(notes: string | null | undefined): FlowNotes {
  const out: FlowNotes = { memo: "", chapter: "", reveal: "", aim: "" };
  const parts = (notes ?? "").replace(/\r\n?/g, "\n").split(/^【(章|開示|狙い)】/m);
  out.memo = parts[0].trim();
  for (let i = 1; i < parts.length; i += 2) out[SECTION[parts[i] as keyof typeof SECTION]] = parts[i + 1].trim();
  return out;
}
export function composeFlowNotes(n: FlowNotes): string {
  return [n.memo.trim(), ...(Object.entries(SECTION) as [string, keyof FlowNotes][]).map(([label, k]) => (n[k].trim() ? `【${label}】${n[k].trim()}` : ""))].filter(Boolean).join("\n");
}

/* ---------------- 表を読む ---------------- */

export interface FlowItem {
  title: string;
  row: number;
  summary?: string;
  status?: SceneStatus;
  /** 書いてあったものだけ */
  notes: Partial<FlowNotes>;
}
export interface ParsedFlowSheet {
  events: FlowItem[];
  errors: SheetIssue[];
  warnings: SheetIssue[];
}

function headerMap(row: string[]) {
  const map = new Map<FlowKey, number>();
  row.forEach((raw, i) => {
    // 「狙い（読者にどう思わせるか）」のような説明つきの見出しも読む
    const h = raw.replace(/[（(].*$/, "").replace(/\s/g, "");
    const col = FLOW_SHEET_COLUMNS.find((c) => c.header === h);
    if (col && !map.has(col.key)) map.set(col.key, i);
  });
  return map;
}

export function parseFlowRows(rows: string[][]): ParsedFlowSheet {
  const out: ParsedFlowSheet = { events: [], errors: [], warnings: [] };
  const headIndex = rows.slice(0, 5).findIndex((r) => headerMap(r).has("title"));
  if (headIndex < 0) {
    out.errors.push({ row: 1, message: "1行目に「イベント」の見出しが必要です" });
    return out;
  }
  const cols = headerMap(rows[headIndex]);
  const body = rows.slice(headIndex + 1);
  if (body.length > PLOT_SHEET_MAX_ROWS) out.errors.push({ row: 0, message: `一度に取り込めるのは${PLOT_SHEET_MAX_ROWS}行までです` });
  body.slice(0, PLOT_SHEET_MAX_ROWS).forEach((r, i) => {
    const row = headIndex + i + 2;
    const cell = (k: FlowKey) => {
      const idx = cols.get(k);
      return idx === undefined ? "" : (r[idx] ?? "").replace(/\r\n?/g, "\n").trim();
    };
    // 番号だけが入っている行は、空の行と同じ
    if (FLOW_SHEET_COLUMNS.every((c) => c.key === "no" || !cell(c.key))) return;
    const title = cell("title").slice(0, 120);
    if (!title) return void out.errors.push({ row, message: "イベントが空です" });

    let item = out.events.find((e) => normTitle(e.title) === normTitle(title));
    if (item) out.warnings.push({ row, message: `イベント「${title}」が2回あるので、1つにまとめます（同じ列は下の行を使います）` });
    else {
      item = { title, row, notes: {} };
      out.events.push(item);
    }
    const summary = cell("summary");
    if (summary) item.summary = summary.slice(0, 10000);
    for (const k of ["chapter", "reveal", "aim", "memo"] as const) {
      const v = cell(k);
      if (v) item.notes[k] = v;
    }
    const status = cell("status");
    if (status) {
      const s = SCENE_STATUS_BY_TEXT.get(status);
      if (s) item.status = s;
      else out.warnings.push({ row, message: `状態「${status}」はわからないので飛ばします（使えるもの：${SCENE_STATUSES.map((x) => SCENE_STATUS_LABEL[x]).join("・")}）` });
    }
  });
  return out;
}
