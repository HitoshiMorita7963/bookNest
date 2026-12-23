import { bodyLines, plainLine } from "@/lib/manuscript";

/** しおりの位置から先、何文字を目印（anchor）として覚えるか */
export const BOOKMARK_ANCHOR_LEN = 24;

/** しおりの位置 pos から先の本文を目印として切り出す */
export function bookmarkAnchor(content: string, pos: number): string {
  const at = Math.max(0, Math.min(pos, content.length));
  return content.slice(at, at + BOOKMARK_ANCHOR_LEN);
}

/**
 * しおりの今の位置を探す。
 * しおりを置いたあとに本文を書き直していると pos がずれるので、目印（anchor）の文字列を探し直し、元の位置にいちばん近いものを選ぶ。
 * 目印が見つからなければ、前半だけで探し、それでもなければ pos をそのまま（本文の長さまで）使う
 */
export function locateBookmark(content: string, pos: number, anchor: string): number {
  const clamp = Math.max(0, Math.min(pos, content.length));
  if (!anchor || content.startsWith(anchor, clamp)) return clamp;
  for (const key of [anchor, anchor.slice(0, Math.ceil(anchor.length / 2))]) {
    if (key.trim().length < 4) continue;
    let best = -1;
    for (let i = content.indexOf(key); i >= 0; i = content.indexOf(key, i + 1)) {
      if (best < 0 || Math.abs(i - pos) < Math.abs(best - pos)) best = i;
    }
    if (best >= 0) return best;
  }
  return clamp;
}

/**
 * プレビューの各行（bodyLines と同じ分け方）が本文の何文字目から始まるか。
 * bodyLines は先頭の空行を落とすので、その分ずらす
 */
export function lineStarts(content: string): number[] {
  const text = content.replace(/\r\n?/g, "\n");
  let at = text.match(/^\n+/)?.[0].length ?? 0;
  return bodyLines(text).map((l) => {
    const start = at;
    at += l.length + 1;
    return start;
  });
}

/** 本文の pos 文字目がプレビューの何行目にあたるか */
export function lineAt(starts: number[], pos: number): number {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= pos) i++;
  return i;
}

/** しおりの場所を人に見せる短い文（ルビ・傍点の記法を外し、改行は詰める） */
export function bookmarkExcerpt(anchor: string, max = 20): string {
  // 目印はルビ・傍点の途中で切れていることがあるので、閉じていない《…と残った | を外す
  const text = plainLine(anchor.replace(/\s*\n\s*/g, " ").replace(/《[^》]*$/, ""))
    .replace(/[|｜《》]/g, "")
    .replace(/^[\s　]+/, "");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
