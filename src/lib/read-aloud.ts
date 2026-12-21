/**
 * 読み上げ用に、本文を文ごとに区切る。
 * start・end は本文の位置（読んでいる文を本文で選ぶため）、speech は読ませる文字（ルビは読みを、傍点は中の字を読む）。
 */
import { parseInline } from "@/lib/manuscript";

export interface SpeechChunk {
  start: number;
  end: number;
  speech: string;
}

/** 読み上げに使う字（ルビは読み） */
export function spokenText(raw: string): string {
  return parseInline(raw)
    .map((s) => ("text" in s ? s.text : "ruby" in s ? s.ruby : s.emphasis))
    .join("")
    .replace(/[　\s]+/g, " ")
    .trim();
}

/** from の位置を含む文から後ろを、文ごとに区切る（。！？と改行で区切り、閉じかっこは前の文につける） */
export function speechChunks(text: string, from = 0): SpeechChunk[] {
  const out: SpeechChunk[] = [];
  const re = /[^。！？!?\n]*(?:[。！？!?]+[」』）]*|\n|$)/g;
  for (const m of text.matchAll(re)) {
    if (!m[0]) {
      re.lastIndex++;
      if (m.index >= text.length) break;
      continue;
    }
    const start = m.index;
    const end = m.index + m[0].replace(/\n$/, "").length;
    if (end <= from) continue;
    const speech = spokenText(text.slice(start, end));
    if (speech) out.push({ start, end, speech });
  }
  return out;
}
