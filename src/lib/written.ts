/** 「書いた字数」の数え方：前の本文と比べて、新しく書いた字を数える。執筆画面とサーバーの両方で使う */
import { plainLine } from "./manuscript";
import { diffText } from "./text-diff";

/** 数える字だけにする：ルビなどの記法と空白を除き、段落の区切りは残す */
function countable(content: string): string {
  return content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => plainLine(l).replace(/\s/g, ""))
    .filter(Boolean)
    .join("\n");
}
const len = (s: string) => [...s.replace(/\n/g, "")].length;
/** diffText が字ごとの比較をあきらめる大きさ（消した字数 × 足した字数） */
const TOO_BIG = 4_000_000;

/** before → after で、新しく書いた字数と削った字数。空白とルビは数えない */
export function writtenDiff(before: string, after: string): { added: number; removed: number } {
  const parts = diffText(countable(before), countable(after));
  let added = 0;
  let removed = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = parts[i + 1];
    if (p.op === "del" && next?.op === "add" && p.text.length * next.text.length > TOO_BIG) {
      // 一度に大きく変わり、どこを書いたのか比べきれないときは、字数の差だけを数える（多く数えすぎないように）
      const diff = len(next.text) - len(p.text);
      added += Math.max(0, diff);
      removed += Math.max(0, -diff);
      i++;
    } else if (p.op === "add") added += len(p.text);
    else if (p.op === "del") removed += len(p.text);
  }
  return { added, removed };
}

/**
 * 自分で書いたのではない入力：貼り付け・ドラッグでの移動・元に戻す／やり直し（InputEvent.inputType）。
 * これらで増えた字は「書いた字数」に入れない
 */
export function isCopiedInput(inputType: string | undefined): boolean {
  return !!inputType && /^(insertFromPaste|insertFromDrop|insertFromYank|historyUndo|historyRedo)/.test(inputType);
}
