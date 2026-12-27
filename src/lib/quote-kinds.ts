/** フレーズの分類：書くときに「どんな書き方の参考にするか」で探すための決まった選択肢（自由に付けるのはタグ） */
export const QUOTE_KINDS = ["情景", "心情", "会話", "動作", "比喩", "書き出し", "結び"] as const;
export type QuoteKind = (typeof QUOTE_KINDS)[number];
/** 絞り込みで「まだ分類を付けていないもの」を表す値 */
export const NO_KIND = "none";

export const isQuoteKind = (v: unknown): v is QuoteKind => (QUOTE_KINDS as readonly unknown[]).includes(v);

/** DB の値（「|情景|心情|」。なければ空）を配列にする */
export function parseKinds(value: string | null | undefined): QuoteKind[] {
  const set = new Set((value ?? "").split("|"));
  return QUOTE_KINDS.filter((k) => set.has(k));
}
/** 配列を DB の値にする。両端にも | を付け、「|心情|」で探せるようにする */
export function joinKinds(kinds: readonly string[]): string {
  const list = QUOTE_KINDS.filter((k) => kinds.includes(k));
  return list.length ? `|${list.join("|")}|` : "";
}
