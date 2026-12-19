/** 原稿のページの形（1行の字数 × 1ページの行数）。選んだ形は cookie に覚え、この端末のすべての作品で使う */
export const PAGE_FORMATS = {
  "40x40": { label: "40字×40行", cols: 40, rows: 40, unit: "ページ" },
  "40x30": { label: "40字×30行", cols: 40, rows: 30, unit: "ページ" },
  "20x20": { label: "400字詰め原稿用紙", cols: 20, rows: 20, unit: "枚" },
} as const;
export type PageFormat = keyof typeof PAGE_FORMATS;
export const PAGE_FORMAT_KEYS = Object.keys(PAGE_FORMATS) as PageFormat[];
export const PAGE_FORMAT_COOKIE = "booknest-page-format";

export const parsePageFormat = (v: unknown): PageFormat => PAGE_FORMAT_KEYS.find((k) => k === v) ?? "40x40";

/** 行数（その形の字数で折り返したもの）を「12.3ページ」「12.3枚」にする。端数は小数第1位に切り上げる */
export function formatPages(lines: number, format: PageFormat): string {
  const { rows, unit } = PAGE_FORMATS[format];
  return `${(Math.ceil((lines * 10) / rows) / 10).toLocaleString("ja-JP", { minimumFractionDigits: 1 })}${unit}`;
}
