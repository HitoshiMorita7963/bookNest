/**
 * プロットの表（Excel・CSV）。1行＝1シーン。プロットタブで書き出し・取り込みに使う。
 *
 *   章 | シーン | 状態 | 何を | いつ | どこで | 誰が | なぜ | どのように | 感情 | つながり
 *
 * - シーンが空の行は、章そのもののプロット（何を・5W1H・感情）
 * - 章が空の行は、上の行と同じ章
 * - 空のセルは「変えない」。書いてあるセルだけ上書きする
 * - 誰が：「ハル、ミオ」
 * - 取り込みを止めるのは、章・シーンの名前がわからないときだけ。ほかの読めないセルは、そこだけ飛ばして知らせる
 * - 感情：1行に1人（セル内で改行）。「ハル：不安・焦り → 決意（きっかけ） → 安堵」
 * - つながり：1行に1本（セル内で改行）。「伏線 → 旅立ち：父の鍵」。先は「シーン名」か「章名 / シーン名」
 */
import { SCENE_STATUSES, SCENE_STATUS_LABEL, type SceneStatus } from "@/lib/constants";
import { SCENE_LINK_KINDS, SCENE_LINK_LABEL, type SceneLinkKind } from "@/lib/scene-links";

/** 取り込む Excel のシート名。想定外のデータを取り込まないよう、この名前のシートだけを読む */
export const PLOT_SHEET_NAME = "プロット";
export const PLOT_SHEET_MAX_ROWS = 2000;

export type PlotTextKey = "summary" | "when" | "where" | "why" | "how";
type ColumnKey = "chapter" | "scene" | "status" | PlotTextKey | "who" | "emotions" | "links";

/** 列（並び順は書き出すときの順。取り込むときは見出しの名前で探すので、順番は自由） */
export const PLOT_SHEET_COLUMNS: { key: ColumnKey; header: string; aliases: string[]; width: number; help: string }[] = [
  { key: "chapter", header: "章", aliases: ["章名", "章タイトル"], width: 18, help: "章の名前。空なら上の行と同じ章" },
  { key: "scene", header: "シーン", aliases: ["シーン名"], width: 18, help: "シーンの名前。空なら章そのもののプロット" },
  { key: "status", header: "状態", aliases: [], width: 8, help: SCENE_STATUSES.map((s) => SCENE_STATUS_LABEL[s]).join("・") },
  { key: "summary", header: "何を", aliases: ["出来事", "概要"], width: 36, help: "何が起きるか" },
  { key: "when", header: "いつ", aliases: [], width: 14, help: "" },
  { key: "where", header: "どこで", aliases: ["場所"], width: 14, help: "" },
  { key: "who", header: "誰が", aliases: ["登場人物", "人物"], width: 16, help: "「ハル、ミオ」のように区切る" },
  { key: "why", header: "なぜ", aliases: ["目的"], width: 24, help: "" },
  { key: "how", header: "どのように", aliases: ["展開"], width: 24, help: "" },
  { key: "emotions", header: "感情", aliases: ["人物の感情"], width: 36, help: "1行に1人：ハル：不安・焦り → 決意（きっかけ）" },
  { key: "links", header: "つながり", aliases: [], width: 30, help: "1行に1本：伏線 → シーン名：メモ" },
];

const MAX: Record<PlotTextKey, number> = { summary: 10000, when: 500, where: 500, why: 2000, how: 2000 };

/** 表の行番号つきの誤り・お知らせ（row が 0 なら表全体のこと） */
export interface SheetIssue {
  row: number;
  message: string;
}
export interface SheetEmotion {
  name: string;
  beats: { emotions: string[]; note: string }[];
}
export interface SheetLink {
  kind: SceneLinkKind;
  /** 「シーン名」か「章名 / シーン名」 */
  target: string;
  note: string;
  row: number;
}
export interface SheetItem {
  title: string;
  /** 表の行番号（見出しの行が1） */
  row: number;
  fields: Partial<Record<PlotTextKey, string>>;
  status?: SceneStatus;
  who?: string[];
  emotions?: SheetEmotion[];
  links?: SheetLink[];
}
export interface SheetChapter extends SheetItem {
  scenes: SheetItem[];
}
export interface ParsedPlotSheet {
  chapters: SheetChapter[];
  /** 章・シーンの名前がわからない行。1つでもあれば取り込まない */
  errors: SheetIssue[];
  /** そこだけ飛ばして取り込むもの */
  warnings: SheetIssue[];
}

/** 状態の書き方（画面の名前・英語・言い換え） */
export const SCENE_STATUS_BY_TEXT = new Map<string, SceneStatus>([
  ...SCENE_STATUSES.map((s) => [SCENE_STATUS_LABEL[s], s] as const),
  ...SCENE_STATUSES.map((s) => [s, s] as const),
  ["構成", "OUTLINE"],
  ["下書き", "DRAFT"],
  ["推敲", "REVISED"],
  ["完了", "COMPLETED"],
]);

export const normTitle = (s: string) => s.replace(/\s+/g, " ").trim();

function linkKind(s: string): SceneLinkKind | null {
  const t = s.replace(/\s/g, "");
  for (const k of SCENE_LINK_KINDS) if (t === k || t === SCENE_LINK_LABEL[k].label.replace(/\s/g, "")) return k;
  const alias: Record<string, SceneLinkKind> = { 回収: "伏線", 伏線回収: "伏線", 結果: "原因", 因果: "原因", 同時: "並行", 同時進行: "並行", つながり: "その他" };
  return alias[t] ?? null;
}

/** 「不安・焦り → 決意（灯りが消えたのを見て） → 安堵」 */
export function parseEmotionFlow(s: string): SheetEmotion["beats"] {
  return s
    .split(/\s*(?:→|->|⇒)\s*/)
    .map((step) => {
      const m = step.match(/^(.*?)\s*[（(]([^（）()]*)[)）]\s*$/);
      const emotions = (m ? m[1] : step)
        .split(/[・、,，/／]/)
        .map((x) => x.trim().slice(0, 20))
        .filter(Boolean);
      return { emotions: [...new Set(emotions)], note: (m ? m[2].trim() : "").slice(0, 300) };
    })
    .filter((b) => b.emotions.length || b.note)
    .slice(0, 12);
}

/** 書き出す形：「不安・焦り → 決意（きっかけ）」 */
export function formatEmotionFlow(beats: SheetEmotion["beats"]): string {
  return beats.map((b) => `${b.emotions.join("・")}${b.note ? `（${b.note.replace(/[（）()]/g, "")}）` : ""}`).join(" → ");
}

const lines = (s: string) =>
  s
    .split(/\r?\n|；/)
    .map((x) => x.trim())
    .filter(Boolean);

/** 見出し → 列の番号 */
function headerMap(row: string[]): Map<ColumnKey, number> {
  const map = new Map<ColumnKey, number>();
  row.forEach((raw, i) => {
    // 「感情（1行に1人）」のような説明つきの見出しも読む
    const h = raw.replace(/[（(].*$/, "").replace(/\s/g, "");
    const col = PLOT_SHEET_COLUMNS.find((c) => c.header === h || c.aliases.includes(h));
    if (col && !map.has(col.key)) map.set(col.key, i);
  });
  return map;
}

/** 表（セルの文字の2次元配列）を読む */
export function parsePlotRows(rows: string[][]): ParsedPlotSheet {
  const out: ParsedPlotSheet = { chapters: [], errors: [], warnings: [] };
  const err = (row: number, message: string) => void out.errors.push({ row, message });
  const warn = (row: number, message: string) => void out.warnings.push({ row, message });
  /** 「状態」が書いてある章の行（章には状態がないので使わない） */
  const chapterStatusRows: number[] = [];
  // 見出しの行（上の5行から「章」と「シーン」がある行を探す）
  const headIndex = rows.slice(0, 5).findIndex((r) => {
    const m = headerMap(r);
    return m.has("chapter") && m.has("scene");
  });
  if (headIndex < 0) {
    err(1, "1行目に「章」「シーン」の見出しが必要です（書き出したファイルを使うとかんたんです）");
    return out;
  }
  const cols = headerMap(rows[headIndex]);
  const body = rows.slice(headIndex + 1);
  if (body.length > PLOT_SHEET_MAX_ROWS) err(0, `一度に取り込めるのは${PLOT_SHEET_MAX_ROWS}行までです`);

  const chapters = new Map<string, SheetChapter>();
  let current: SheetChapter | null = null;
  body.slice(0, PLOT_SHEET_MAX_ROWS).forEach((r, i) => {
    const row = headIndex + i + 2;
    const cell = (k: ColumnKey) => {
      const idx = cols.get(k);
      return idx === undefined ? "" : (r[idx] ?? "").replace(/\r\n?/g, "\n").trim();
    };
    if (r.every((v) => !String(v ?? "").trim())) return;

    const chapterTitle = cell("chapter").slice(0, 120);
    const sceneTitle = cell("scene").slice(0, 120);
    if (chapterTitle) {
      const k = normTitle(chapterTitle);
      current = chapters.get(k) ?? null;
      if (!current) {
        current = { title: chapterTitle, row, fields: {}, scenes: [] };
        chapters.set(k, current);
        out.chapters.push(current);
      }
    }
    if (!current) return err(row, "章が空です（最初の行には章を書いてください）");
    const chapter: SheetChapter = current;

    let item: SheetItem;
    if (sceneTitle) {
      const same = chapter.scenes.find((s) => normTitle(s.title) === normTitle(sceneTitle));
      if (same) warn(row, `シーン「${sceneTitle}」が章「${chapter.title}」に2回あるので、1つにまとめます（同じ列は下の行を使います）`);
      item = same ?? { title: sceneTitle, row, fields: {} };
      if (!same) chapter.scenes.push(item);
    } else {
      if (!chapterTitle) return err(row, "章もシーンも空です");
      item = chapter;
    }

    for (const k of ["summary", "when", "where", "why", "how"] as const) {
      const v = cell(k);
      if (v) item.fields[k] = v.slice(0, MAX[k]);
    }
    const status = cell("status");
    if (status) {
      if (!sceneTitle) chapterStatusRows.push(row);
      else {
        const s = SCENE_STATUS_BY_TEXT.get(status);
        if (s) item.status = s;
        else warn(row, `状態「${status}」はわからないので飛ばします（使えるもの：${SCENE_STATUSES.map((x) => SCENE_STATUS_LABEL[x]).join("・")}）`);
      }
    }
    const who = cell("who");
    if (who)
      item.who = who
        .split(/[、,，・/／\n]/)
        .map((x) => x.trim().slice(0, 60))
        .filter(Boolean);
    const emotions = cell("emotions");
    if (emotions) {
      const read: SheetEmotion[] = [];
      for (const l of lines(emotions)) {
        const m = l.match(/^(.+?)\s*[:：]\s*(.*)$/);
        if (!m) {
          warn(row, `感情「${l.slice(0, 20)}」は「人物：感情 → 感情」の形ではないので飛ばします`);
          continue;
        }
        const name = m[1].trim().slice(0, 60);
        read.push({ name, beats: parseEmotionFlow(m[2]) });
      }
      // 1つも読めなかったときは「書いていない」と同じ（今ある感情を消さない）
      for (const e of read) item.emotions = [...(item.emotions ?? []).filter((x) => x.name !== e.name), e];
    }
    const links = cell("links");
    if (links) {
      if (!sceneTitle) warn(row, "章の行の「つながり」は飛ばします（つながりはシーンの行に書きます）");
      else {
        item.links ??= [];
        for (const l of lines(links)) {
          // 「伏線 → 旅立ち：父の鍵」：最後の → の後ろがつなげる先
          const [, head = "", note = ""] = l.match(/^([^:：]*)(?:[:：]([\s\S]*))?$/)!;
          const parts = head.split(/\s*(?:→|->|⇒)\s*/).filter(Boolean);
          const target = parts.pop()?.trim() ?? "";
          const kind = parts.length ? linkKind(parts.join("→")) : "その他";
          if (!target || !kind) {
            warn(row, `つながり「${l.slice(0, 20)}」は種類か先がわからないので飛ばします（種類：${SCENE_LINK_KINDS.join("・")}）`);
            continue;
          }
          item.links.push({ kind, target, note: note.trim().slice(0, 200), row });
        }
      }
    }
  });
  if (chapterStatusRows.length) warn(0, `章には状態がないので、章の行の「状態」は使いません（${chapterStatusRows.slice(0, 20).join("・")}行目${chapterStatusRows.length > 20 ? " など" : ""}）`);
  return out;
}

/** CSV を読む（"…" の中の改行・カンマ・"" に対応） */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  // タブ区切り（Excel からのコピーなど）も読む
  const sep = !s.split("\n", 1)[0].includes(",") && s.split("\n", 1)[0].includes("\t") ? "\t" : ",";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
