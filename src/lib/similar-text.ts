/** 本文と保存したフレーズが、続けて何字以上同じなら知らせるか（空白・改行・記号は数えない） */
export const SIMILAR_MIN = 10;

/** 文字と数字だけを残す。at[i] は残した i 文字目の、元の文字列での位置 */
function letters(text: string) {
  let s = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    // サロゲートペア（𠮷など）は半分ずつでも残す
    if (/[\p{L}\p{N}ー々〆\uD800-\uDFFF]/u.test(text[i])) {
      s += text[i];
      at.push(i);
    }
  }
  return { s, at };
}

export interface SimilarHit<T> {
  item: T;
  /** 本文での範囲 */
  start: number;
  end: number;
  /** 続けて同じ字数（記号を除く） */
  length: number;
}

/** 本文に、フレーズと続けて同じところがあるか。フレーズごとにいちばん長い1か所を、長い順に返す */
export function findSimilar<T extends { text: string }>(content: string, items: T[], min = SIMILAR_MIN): SimilarHit<T>[] {
  const body = letters(content);
  // 本文の min 字ごとの並び → 位置
  const index = new Map<string, number[]>();
  for (let i = 0; i + min <= body.s.length; i++) {
    const key = body.s.slice(i, i + min);
    const list = index.get(key);
    if (list) list.push(i);
    else index.set(key, [i]);
  }
  const hits: SimilarHit<T>[] = [];
  for (const item of items) {
    const { s } = letters(item.text);
    let best = 0;
    let from = 0;
    for (let i = 0; i + Math.max(min, best + 1) <= s.length; i++) {
      for (const p of index.get(s.slice(i, i + min)) ?? []) {
        let n = min;
        while (i + n < s.length && p + n < body.s.length && s[i + n] === body.s[p + n]) n++;
        if (n > best) [best, from] = [n, p];
      }
    }
    if (best) hits.push({ item, start: body.at[from], end: body.at[from + best - 1] + 1, length: best });
  }
  return hits.sort((a, b) => b.length - a.length);
}
