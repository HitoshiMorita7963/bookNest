/**
 * 原稿（章・シーンの本文）の書き出し。
 * 本文には小説投稿サイトで一般的な記法を使える：
 *   ルビ  … |漢字《かんじ》（「|」は全角「｜」でも可）。「|」を省くと《》の直前の漢字の並びに振る
 *   傍点  … 《《強調》》
 */

export interface ManuscriptScene {
  title: string;
  content: string;
}
export interface ManuscriptChapter {
  title: string;
  scenes: ManuscriptScene[];
}
export interface Manuscript {
  title: string;
  logline: string | null;
  chapters: ManuscriptChapter[];
}
export interface ManuscriptOptions {
  /** シーン名を見出しとして入れる（入れない場合は、章ごとに漢数字の番号を置く） */
  sceneTitles: boolean;
}

export type Inline = { text: string } | { base: string; ruby: string } | { emphasis: string };

const RUBY = /《《([^《》\n]+)》》|[|｜]([^|｜《》\n]+)《([^《》\n]+)》|([\p{Script=Han}々〆ヶ]+)《([^《》\n]+)》/gu;

/** 1行の本文を、ふつうの文字・ルビ・傍点に分ける */
export function parseInline(line: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of line.matchAll(RUBY)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ emphasis: m[1] });
    else if (m[2] !== undefined) out.push({ base: m[2], ruby: m[3] });
    else out.push({ base: m[4], ruby: m[5] });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last) });
  return out;
}

/** 記法を取り除いた、読んだときの文字列（ルビは親文字だけ） */
export function plainLine(line: string): string {
  return parseInline(line)
    .map((s) => ("text" in s ? s.text : "base" in s ? s.base : s.emphasis))
    .join("");
}

/** 文字数（空白・改行と記法を除く。投稿サイトの文字数に近い数え方） */
export function countChars(content: string): number {
  return [...plainLine(content.replace(/\r\n?/g, "\n")).replace(/\s/g, "")].length;
}

/** 行末にぶら下げてよい文字（行頭に来ないように、前の行の終わりにはみ出させる） */
const HANG = new Set([..."、。，．,.」』）)】〉》"]);

/**
 * cols 字で折り返したときの行数。空行も1行。記法は除き、字下げの空白は1字として数える。
 * 句読点・閉じかっこが行頭に来るときは、前の行にぶら下げる
 */
export function countLines(content: string, cols: number): number {
  if (!content.trim()) return 0;
  return bodyLines(content).reduce((n, raw) => {
    const chars = [...plainLine(raw).replace(/\s+$/, "")];
    let lines = 1;
    let col = 0;
    for (const ch of chars) {
      if (col === cols && !HANG.has(ch)) {
        lines++;
        col = 0;
      }
      if (col < cols) col++;
    }
    return n + lines;
  }, 0);
}

export const bodyLines = (content: string) => content.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "").split("\n");

/** 本文のあるシーンだけを残す（本文がまだない章は省く） */
export function writtenChapters(ms: Manuscript): ManuscriptChapter[] {
  return ms.chapters.map((c) => ({ ...c, scenes: c.scenes.filter((s) => s.content.trim()) })).filter((c) => c.scenes.length);
}

/** 漢数字（1 → 一、12 → 十二、105 → 百五） */
export function toKanjiNumber(n: number): string {
  const digits = "〇一二三四五六七八九";
  if (n === 0) return digits[0];
  return [..."千百十", ""]
    .map((unit, i) => {
      const d = Math.floor(n / 10 ** (3 - i)) % 10;
      return d === 0 ? "" : d === 1 && unit ? unit : digits[d] + unit;
    })
    .join("");
}

/** シーン名を入れないときに、シーンの頭に置く番号。章の中で一から数え、シーンが1つだけの章には置かない */
export const sceneNumber = (index: number, count: number): string | null => (count > 1 ? toKanjiNumber(index + 1) : null);

/** 原稿の分量。lines は cols 字で折り返した行数 */
export function manuscriptStats(ms: Manuscript, cols: number) {
  const scenes = ms.chapters.flatMap((c) => c.scenes);
  const written = scenes.filter((s) => s.content.trim());
  return {
    chapters: ms.chapters.length,
    scenes: scenes.length,
    written: written.length,
    chars: written.reduce((n, s) => n + countChars(s.content), 0),
    lines: written.reduce((n, s) => n + countLines(s.content, cols), 0),
  };
}

/**
 * テキスト（.txt）。記法はそのまま残す（投稿サイトに貼り付けるとルビ・傍点になる）。
 */
export function manuscriptText(ms: Manuscript, opts: ManuscriptOptions): string {
  const parts: string[] = [ms.title];
  if (ms.logline?.trim()) parts.push(ms.logline.trim());
  for (const c of writtenChapters(ms)) {
    parts.push("", "", c.title, "");
    c.scenes.forEach((s, i) => {
      const no = sceneNumber(i, c.scenes.length);
      if (opts.sceneTitles) parts.push(`◆${s.title}`, "");
      else if (no) parts.push(no, "");
      parts.push(...bodyLines(s.content), "");
    });
  }
  return parts.join("\n").replace(/\n{4,}/g, "\n\n\n").trimEnd() + "\n";
}

/** ダウンロードするファイル名（ファイル名に使えない文字を除く） */
export function manuscriptFileName(title: string, ext: string) {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 60) || "原稿";
  return `${safe}.${ext}`;
}
