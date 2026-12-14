/**
 * 作品の取り込み（インポート）形式。画面（取り込む前の確認）とサーバー（保存）の両方で使う。
 *
 * Markdown 風のテキスト。大見出し（#）で種類を分け、その下に ## で1つずつ書く。
 *   # 作品        … 作品の情報（## はなし。キー：値 を並べる）
 *   # 人物        … ## 人物の名前
 *   # 世界観      … ## 項目名
 *   # 全体の流れ  … ## 起承転結などの項目名
 *   # 本文        … ## 章の名前 → ### シーンの名前（「# 章・シーン」「# プロット」でもよい）
 *   # メモ        … ## メモのタイトル
 * 項目は「キー：値」（「:」でもよい）。長い文章は次の行に続けて書くか、``` で囲む（本文は ``` で囲む）。
 * 感情・つながり・関係 は、次の行から「- 」で始めて並べる。
 * 大見出しがないときは、プロットだけの形式（# 章 → ## シーン）として読む。
 * 空行と、「>」「//」で始まる行（メモ書き）は読み飛ばす。
 */
import {
  CREATIVE_CATEGORIES,
  CREATIVE_CATEGORY_LABEL,
  NOTE_STATUSES,
  NOTE_STATUS_LABEL,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABEL,
  SCENE_STATUSES,
  SCENE_STATUS_LABEL,
} from "@/lib/constants";
import { SCENE_LINK_KINDS, SCENE_LINK_LABEL, type SceneLinkKind } from "@/lib/scene-links";

export const IMPORT_MAX_CHARS = 1_000_000;
export const IMPORT_MAX_ITEMS = 1000;

export type SectionKind = "project" | "character" | "world" | "plot" | "chapter" | "note";
type ItemKind = SectionKind | "scene";

export interface ImportEmotion {
  name: string;
  beats: { emotions: string[]; note: string }[];
}
export interface ImportSceneLink {
  kind: SceneLinkKind;
  /** つなげる先：「シーン名」か「章名 / シーン名」 */
  target: string;
  note: string;
  line: number;
}
export interface ImportRelation {
  /** 相手の名前 */
  target: string;
  label: string;
  notes: string;
  line: number;
}
export interface ImportItem {
  title: string;
  line: number;
  /** 書いてあった項目だけ入る（書いていない項目は取り込むときに変えない） */
  fields: Record<string, string>;
  who?: string[];
  tags?: string[];
  emotions?: ImportEmotion[];
  links?: ImportSceneLink[];
  relations?: ImportRelation[];
}
export interface ImportChapter extends ImportItem {
  scenes: ImportItem[];
}
export interface ParsedImport {
  /** # 作品 の項目（なければ null） */
  project: ImportItem | null;
  characters: ImportItem[];
  world: ImportItem[];
  plots: ImportItem[];
  chapters: ImportChapter[];
  notes: ImportItem[];
  errors: { line: number; message: string }[];
}

/* ---------------- 大見出し・項目名 ---------------- */

const SECTIONS: Record<string, SectionKind> = {
  作品: "project",
  作品情報: "project",
  人物: "character",
  登場人物: "character",
  世界観: "world",
  設定: "world",
  全体の流れ: "plot",
  流れ: "plot",
  本文: "chapter",
  "章・シーン": "chapter",
  章: "chapter",
  プロット: "chapter",
  メモ: "note",
  創作メモ: "note",
};

/** 特別な項目：@who（名前の並び）・@tags・@emotions・@links・@relations（「- 」で並べる） */
const PLAN_KEYS = {
  何を: "summary",
  出来事: "summary",
  概要: "summary",
  いつ: "when",
  どこで: "where",
  誰が: "@who",
  登場人物: "@who",
  なぜ: "why",
  目的: "why",
  どのように: "how",
  展開: "how",
  感情: "@emotions",
  人物の感情: "@emotions",
};
const KEYS: Record<ItemKind, Record<string, string>> = {
  project: { タイトル: "title", 作品名: "title", 題名: "title", 一行あらすじ: "logline", ログライン: "logline", あらすじ: "synopsis", 作品概要: "synopsis", 概要: "synopsis", テーマ: "theme", ジャンル: "genre", 状態: "status" },
  character: {
    役割: "role",
    年齢: "age",
    見た目: "appearance",
    外見: "appearance",
    性格: "personality",
    背景: "background",
    生い立ち: "background",
    目的: "goal",
    葛藤: "conflict",
    口調: "speechStyle",
    話し方: "speechStyle",
    メモ: "notes",
    関係: "@relations",
  },
  world: { 分類: "category", カテゴリ: "category", 内容: "content" },
  plot: { 状態: "status", 概要: "summary", 何を: "summary", 内容: "summary", メモ: "notes" },
  chapter: PLAN_KEYS,
  scene: { ...PLAN_KEYS, 状態: "status", つながり: "@links", 本文: "content" },
  note: { 分類: "category", 状態: "status", 内容: "content", タグ: "@tags" },
};
/** 複数行で書ける項目 */
const TEXT_FIELDS = new Set(["synopsis", "appearance", "personality", "background", "goal", "conflict", "speechStyle", "notes", "content", "summary", "why", "how"]);
/** 文字数の上限（入力画面と同じ） */
const MAX: Record<string, number> = {
  title: 120,
  logline: 300,
  synopsis: 20000,
  theme: 300,
  genre: 60,
  role: 40,
  age: 40,
  appearance: 5000,
  personality: 5000,
  background: 10000,
  goal: 5000,
  conflict: 5000,
  speechStyle: 5000,
  notes: 10000,
  category: 20,
  content: 200000,
  summary: 10000,
  when: 500,
  where: 500,
  why: 2000,
  how: 2000,
};

/* ---------------- 値の読み取り ---------------- */

const byLabel = <T extends string>(values: readonly T[], label: Record<T, string>, extra: Record<string, T> = {}) =>
  new Map<string, T>([...values.map((v) => [label[v], v] as const), ...values.map((v) => [v, v] as const), ...Object.entries(extra)]);
const STATUS: Partial<Record<ItemKind, Map<string, string>>> = {
  project: byLabel(PROJECT_STATUSES, PROJECT_STATUS_LABEL, { 企画: "PLANNING", 完成: "COMPLETED", 完了: "COMPLETED" }),
  scene: byLabel(SCENE_STATUSES, SCENE_STATUS_LABEL, { 構成: "OUTLINE", 下書き: "DRAFT", 推敲: "REVISED", 完了: "COMPLETED" }),
  plot: byLabel(SCENE_STATUSES, SCENE_STATUS_LABEL, { 構成: "OUTLINE", 下書き: "DRAFT", 推敲: "REVISED", 完了: "COMPLETED" }),
  note: byLabel(NOTE_STATUSES, NOTE_STATUS_LABEL),
};
const NOTE_CATEGORY = byLabel(CREATIVE_CATEGORIES, CREATIVE_CATEGORY_LABEL, { 世界観: "SETTING", プロット: "PLOT", 会話: "DIALOGUE" });

function linkKind(s: string): SceneLinkKind | null {
  const t = s.replace(/\s/g, "");
  for (const k of SCENE_LINK_KINDS) if (t === k || t === SCENE_LINK_LABEL[k].label.replace(/\s/g, "")) return k;
  const alias: Record<string, SceneLinkKind> = { 回収: "伏線", 伏線回収: "伏線", 結果: "原因", 因果: "原因", 同時: "並行", 同時進行: "並行", つながり: "その他" };
  return alias[t] ?? null;
}

const splitNames = (s: string) =>
  s
    .split(/[、,，・/／]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** 「不安・焦り → 決意（灯りが消えたのを見て） → 安堵」 */
export function parseEmotionFlow(s: string): ImportEmotion["beats"] {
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

/* ---------------- 読み取り ---------------- */

export function parseProjectImport(input: string): ParsedImport {
  const out: ParsedImport = { project: null, characters: [], world: [], plots: [], chapters: [], notes: [], errors: [] };
  const err = (line: number, message: string) => void out.errors.push({ line, message });
  if (input.length > IMPORT_MAX_CHARS) {
    err(0, `長すぎます（${IMPORT_MAX_CHARS.toLocaleString()}字まで）`);
    return out;
  }
  const lines = input.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  // 大見出し（# 人物 など）があれば全部の形式、なければプロットだけの形式（# 章 → ## シーン）
  const full = lines.some((l) => {
    const m = l.trim().match(/^#\s*(.+)$/);
    return !!m && m[1].trim() in SECTIONS;
  });

  let section: SectionKind | null = full ? null : "chapter";
  let chapter: ImportChapter | null = null;
  let item: { kind: ItemKind; data: ImportItem } | null = null;
  /** いま書いている項目（続きの行・「- 」の並び の受け先） */
  let open: string | null = null;
  let fence: { field: string; lines: string[]; line: number } | null = null;
  let count = 0;

  const startItem = (kind: ItemKind, title: string, line: number) => {
    if (++count > IMPORT_MAX_ITEMS) {
      if (count === IMPORT_MAX_ITEMS + 1) err(line, `一度に取り込めるのは${IMPORT_MAX_ITEMS}件までです`);
      item = null;
      return;
    }
    const data: ImportItem = { title: title.slice(0, kind === "character" ? 80 : 120), line, fields: {} };
    if (kind === "chapter") {
      chapter = { ...data, scenes: [] };
      out.chapters.push(chapter);
      item = { kind, data: chapter };
      return;
    }
    if (kind === "scene") chapter!.scenes.push(data);
    else if (kind === "character") out.characters.push(data);
    else if (kind === "world") out.world.push(data);
    else if (kind === "plot") out.plots.push(data);
    else if (kind === "note") out.notes.push(data);
    item = { kind, data };
  };

  lines.forEach((raw, i) => {
    const line = i + 1;
    // ``` で囲んだ文章：そのまま（行頭の全角スペースも残す）
    if (fence) {
      if (raw.trim() === "```") {
        if (item) item.data.fields[fence.field] = fence.lines.join("\n").slice(0, MAX[fence.field] ?? 20000);
        fence = null;
        open = null;
      } else fence.lines.push(raw);
      return;
    }
    // 全角スペースも trim・\s で扱える。見出しや値の中の全角スペースはそのまま残す
    const t = raw.trim();
    if (t === "```") {
      if (item && open && TEXT_FIELDS.has(open)) fence = { field: open, lines: item.data.fields[open] ? [item.data.fields[open]] : [], line };
      else err(line, "``` の前に「本文：」「内容：」などの項目を書いてください");
      return;
    }
    if (!t || t.startsWith(">") || t.startsWith("//")) {
      if (!t && open && TEXT_FIELDS.has(open)) open = null;
      return;
    }

    // 見出し
    const h = t.match(/^(#{1,3})\s*(.+)$/);
    if (h) {
      open = null;
      const level = h[1].length;
      const title = h[2].trim();
      if (full && level === 1) {
        const s = SECTIONS[title];
        if (!s) return err(line, `「# ${title}」はわかりません（使えるもの：作品・人物・世界観・全体の流れ・本文・メモ）`);
        section = s;
        chapter = null;
        item = null;
        if (s === "project") {
          out.project = out.project ?? { title: "", line, fields: {} };
          item = { kind: "project", data: out.project };
        }
        return;
      }
      // プロットだけの形式では1段ずらして読む（# 章 → ## シーン）
      const depth = full ? level - 1 : level;
      if (!section) return err(line, "最初に「# 人物」「# 本文」などの大見出しを書いてください");
      if (section === "project") return err(line, "「# 作品」の下には見出しを書かず、「タイトル：〜」のように書いてください");
      if (depth === 1) return startItem(section, title, line);
      if (depth === 2 && section === "chapter") {
        if (!chapter) return err(line, `シーン「${title}」の前に、章（${full ? "##" : "#"} 章の名前）を書いてください`);
        return startItem("scene", title, line);
      }
      return err(line, "見出しの # の数が多すぎます");
    }

    if (!item) return err(line, section ? `「${t.slice(0, 20)}」の前に、${full ? "##" : "#"} で名前を書いてください` : "最初に「# 人物」「# 本文」などの大見出しを書いてください");
    const cur = item as { kind: ItemKind; data: ImportItem };

    // 「- 」の並び：感情・つながり・関係
    const li = t.match(/^[-・*＊]\s*(.+)$/);
    if (li && open?.startsWith("@") && open !== "@who" && open !== "@tags") {
      const body = li[1];
      if (open === "@emotions") {
        const kv = body.match(/^(.+?)\s*[:：]\s*(.*)$/);
        if (!kv) return err(line, "感情は「- 人物：感情 → 感情」の形で書いてください");
        const name = kv[1].trim().slice(0, 60);
        cur.data.emotions = [...(cur.data.emotions ?? []).filter((e) => e.name !== name), { name, beats: parseEmotionFlow(kv[2]) }];
        return;
      }
      if (open === "@links") {
        // 「伏線 → 回収 → 扉が開く：古い鍵」：最後の → の後ろがつなげる先
        const [head, note = ""] = body.split(/\s*[:：]\s*/, 2);
        const parts = head.split(/\s*(?:→|->|⇒)\s*/).filter(Boolean);
        const to = parts.pop()?.trim() ?? "";
        const kind = parts.length ? linkKind(parts.join("→")) : "その他";
        if (!to || !kind) return err(line, `つながりの種類がわかりません（使えるもの：${SCENE_LINK_KINDS.map((k) => SCENE_LINK_LABEL[k].label).join("、")}）`);
        (cur.data.links ??= []).push({ kind, target: to, note: note.trim().slice(0, 200), line });
        return;
      }
      if (open === "@relations") {
        // 「ミオ：幼馴染（いつも助け合う）」
        const kv = body.match(/^(.+?)\s*[:：]\s*(.+)$/);
        if (!kv) return err(line, "関係は「- 相手の名前：関係」の形で書いてください");
        const m = kv[2].match(/^(.*?)\s*[（(]([^（）()]*)[)）]\s*$/);
        (cur.data.relations ??= []).push({ target: kv[1].trim(), label: (m ? m[1] : kv[2]).trim().slice(0, 40), notes: (m ? m[2] : "").trim().slice(0, 2000), line });
        return;
      }
    }

    // キー：値
    const kv = t.match(/^([^:：]{1,10}?)\s*[:：]\s*(.*)$/);
    const field = kv ? KEYS[cur.kind][kv[1].trim()] : undefined;
    if (kv && field) {
      const value = kv[2].trim();
      open = field;
      if (field === "@who") {
        cur.data.who = splitNames(value).map((x) => x.slice(0, 60));
        open = null;
      } else if (field === "@tags") {
        cur.data.tags = splitNames(value).map((x) => x.slice(0, 40));
        open = null;
      } else if (field.startsWith("@")) {
        if (value) err(line, `「${kv[1].trim()}」は、次の行から「- 」で始めて書いてください`);
        if (field === "@emotions") cur.data.emotions ??= [];
      } else if (field === "status") {
        open = null;
        const s = STATUS[cur.kind]?.get(value);
        if (!s) return err(line, `状態「${value}」はわかりません（使えるもの：${[...new Set(STATUS[cur.kind]?.keys() ?? [])].filter((k) => /[^A-Z_]/.test(k)).join("・")}）`);
        cur.data.fields.status = s;
      } else if (field === "category" && cur.kind === "note") {
        open = null;
        const c = NOTE_CATEGORY.get(value);
        if (!c) return err(line, `分類「${value}」はわかりません（使えるもの：${CREATIVE_CATEGORIES.map((x) => CREATIVE_CATEGORY_LABEL[x]).join("・")}）`);
        cur.data.fields.category = c;
      } else {
        if (!TEXT_FIELDS.has(field)) open = null;
        cur.data.fields[field] = value.slice(0, MAX[field] ?? 20000);
      }
      return;
    }

    // 複数行の項目の続き
    if (open && TEXT_FIELDS.has(open)) {
      const prev = cur.data.fields[open];
      cur.data.fields[open] = (prev ? `${prev}\n${t}` : t).slice(0, MAX[open] ?? 20000);
      return;
    }
    err(line, `読み取れない行です：${t.slice(0, 30)}`);
  });

  if (fence) err((fence as { line: number }).line, "``` が閉じていません");
  if (full && out.project && out.project.fields.title === "") err(out.project.line, "作品のタイトルが空です");
  if (!out.project && !out.characters.length && !out.world.length && !out.plots.length && !out.chapters.length && !out.notes.length && !out.errors.length) err(0, "取り込む内容が見つかりません");
  return out;
}

/** 取り込む件数（確認の画面用） */
export function countImport(p: ParsedImport) {
  return {
    project: p.project ? 1 : 0,
    characters: p.characters.length,
    world: p.world.length,
    plots: p.plots.length,
    chapters: p.chapters.length,
    scenes: p.chapters.reduce((n, c) => n + c.scenes.length, 0),
    notes: p.notes.length,
  };
}

/** 画面に出す見本（この形式の説明を兼ねる） */
export const IMPORT_SAMPLE = `# 作品
タイトル：灯台の物語
一行あらすじ：灯台守の少年が、嵐の夜に消えた灯りの謎を追う
ジャンル：ファンタジー
テーマ：約束と旅立ち
状態：執筆中
あらすじ：
岬の灯台を守るハルは、ある嵐の夜、灯りが消える瞬間を目撃する。

# 人物

## ハル
役割：主人公
年齢：17
性格：まじめで頑固。人に頼るのが苦手
目的：父との約束を守り、灯台の灯りを絶やさない
口調：「〜だよ」。ていねいだが少しぶっきらぼう
関係：
- ミオ：幼馴染（いつも助け合う）

## ミオ
役割：ヒロイン
関係：
- ハル：幼馴染

# 世界観

## 岬の灯台
分類：地理
内容：港町のはずれ、岬の先に立つ古い灯台。

# 全体の流れ

## 起：嵐の夜
状態：構想
概要：灯台の灯りが消え、ハルが謎に気づく

# 本文

## 第1章　嵐の夜
何を：嵐の夜、灯台の灯りが消える

### 灯台にて
状態：初稿
何を：ハルがひとりで灯台に登り、消えた灯りをともし直す
誰が：ハル、ミオ、港の漁師たち
いつ：嵐の夜
どこで：岬の灯台の最上階
なぜ：父との約束を守るため
どのように：停電した塔を、手回しの発電機で動かす
感情：
- ハル：不安・焦り → 決意（灯りが消えたのを見て） → 安堵
- ミオ：期待 → 心配（ハルが戻らない）
つながり：
- 伏線 → 旅立ち：父の古い鍵
本文：
\`\`\`
　その夜、灯台守のハルはひとりだった。
　窓を打つ雨の音だけが、部屋を満たしていた。
\`\`\`

## 第2章　春の駅

### 旅立ち
何を：ハルが父の鍵を持って町を出る

# メモ

## 灯台の鍵の由来
分類：設定
タグ：伏線、小道具
内容：父が若いころ、港の老人から譲り受けた鍵。
`;
