/**
 * 校正（AI を使わず、この端末の中だけで調べるもの）。
 * - 近くで同じ語句を繰り返していないか
 * - 同じ文末が続いていないか
 * - 機械的に見つかる誤り（助詞の重なり・かっこの閉じ忘れ・ら抜き言葉・記号の書き方）
 * 位置（start・end）は本文の文字列の位置（記法もそのまま数える）。指摘を押すと、本文のその場所を選ぶ。
 */

export type ProofKind = "repeat" | "ending" | "typo" | "style" | "term";
export interface ProofIssue {
  kind: ProofKind;
  start: number;
  end: number;
  message: string;
  /** 直し方が1つに決まるときの置き換え先（「直す」で本文に入れる） */
  fix?: string;
}
export const PROOF_KIND_LABEL: Record<ProofKind, string> = { repeat: "繰り返し", ending: "文末", typo: "誤り？", style: "表記", term: "用語" };
/** 表記の決まり：variants を見つけたら preferred に直す */
export interface TermRuleLite {
  preferred: string;
  variants: string[];
}

/** 同じ語句を「近く」とみなす文字数 */
export const REPEAT_WINDOW = 120;
/** 同じ文末がこの数だけ続いたら知らせる */
export const ENDING_RUN = 3;

const HAS_KANJI_OR_KATA = /[\p{Script=Han}\p{Script=Katakana}ー々]/u;
/** 繰り返していても気にしない語（数・よく使う形式的な語） */
const COMMON = new Set(["自分", "一人", "二人", "一つ", "今日", "明日", "時間", "言う", "思う", "見る", "ところ", "もの", "こと", "それ", "これ", "あれ", "何", "誰", "今", "人"]);

let segmenter: Intl.Segmenter | null = null;
function words(text: string) {
  segmenter ??= new Intl.Segmenter("ja", { granularity: "word" });
  return [...segmenter.segment(text)];
}

/** 近くで同じ語句を繰り返しているところ。人物の名前は除く */
export function findRepeats(text: string, ignore: string[] = []): ProofIssue[] {
  const skip = new Set([...COMMON, ...ignore.map((n) => n.trim()).filter(Boolean)]);
  // 語ごとに、最後に出た位置と、最後に知らせた位置（同じ語のかたまりで何度も知らせない）
  const last = new Map<string, { index: number; reported: number }>();
  const out: ProofIssue[] = [];
  for (const w of words(text)) {
    const word = w.segment;
    if (!w.isWordLike || [...word].length < 2 || !HAS_KANJI_OR_KATA.test(word) || skip.has(word)) continue;
    // 名前の一部（「ハル」と「ハルカ」など）も除く
    if (ignore.some((n) => n && (n.includes(word) || word.includes(n)))) continue;
    const prev = last.get(word);
    let reported = prev?.reported ?? -Infinity;
    if (prev && w.index - prev.index <= REPEAT_WINDOW && w.index - reported > REPEAT_WINDOW) {
      out.push({ kind: "repeat", start: w.index, end: w.index + word.length, message: `「${word}」が近くでくり返されています` });
      reported = w.index;
    }
    last.set(word, { index: w.index, reported });
  }
  return out;
}

/** 地の文の文（セリフの「」の中は除く）と、文末の位置 */
function sentences(text: string) {
  const out: { start: number; end: number; ending: string }[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "「" || ch === "『") depth++;
    else if ((ch === "」" || ch === "』") && depth > 0) {
      depth--;
      // セリフだけの行は文として数えない（次の文はここから）
      if (depth === 0 && (text[i + 1] ?? "\n") === "\n") start = i + 2;
    } else if (ch === "\n") {
      depth = 0;
      start = i + 1;
    } else if (depth === 0 && /[。！？!?]/.test(ch)) {
      const body = text.slice(start, i).replace(/[\s　]+$/, "");
      if (body.trim()) out.push({ start, end: i + 1, ending: endingOf(body) + ch });
      start = i + 1;
    }
  }
  return out;
}
/** 文末の形：最後の1字（「〜た」「〜だ」「〜る」など。「でした」「ました」も「た」） */
function endingOf(body: string) {
  return [...body].at(-1) ?? "";
}

/** 同じ文末が続くところ */
export function findEndings(text: string, run = ENDING_RUN): ProofIssue[] {
  const ss = sentences(text);
  const out: ProofIssue[] = [];
  let i = 0;
  while (i < ss.length) {
    let j = i + 1;
    while (j < ss.length && ss[j].ending === ss[i].ending) j++;
    if (j - i >= run) {
      const e = ss[j - 1];
      out.push({ kind: "ending", start: ss[i].start, end: e.end, message: `「〜${ss[i].ending}」で終わる文が${j - i}文続いています` });
    }
    i = j;
  }
  return out;
}

/** ら抜き言葉になりやすい動詞（一段活用・「来る」） */
const RANUKI = /(?:見|来|着|寝|居|起き|食べ|考え|決め|信じ|変え|覚え|教え|答え|伝え|続け|受け|助け|逃げ|投げ|止め|閉じ|感じ|借り|降り|生き|落ち|調べ|比べ|集め|始め|諦め|認め|求め|眺め|耐え|迎え|与え|超え|越え|捨て|建て|育て|当て|隠れ|忘れ|離れ|慣れ|入れ|見つけ|出かけ)れ(?:る|ない|なかっ|た|て|ます|ません)/g;

/** 機械的に見つかる誤り・表記のゆれ */
export function findTypos(text: string): ProofIssue[] {
  const out: ProofIssue[] = [];
  const add = (kind: ProofKind, start: number, end: number, message: string) => out.push({ kind, start, end, message });
  // 助詞の重なり（「のの」「をを」など。「ののしる」「ははは」は除く）
  for (const m of text.matchAll(/(?<![をがにのはで])([をがにのはで])\1(?![をがにのはでし])/g)) add("typo", m.index, m.index + 2, `「${m[0]}」と助詞が重なっています`);
  // 句読点の重なり
  for (const m of text.matchAll(/([、。])\1+|、。|。、/g)) add("typo", m.index, m.index + m[0].length, `句読点が重なっています`);
  for (const m of text.matchAll(RANUKI)) {
    const stem = m[0].replace(/れ(る|ない|なかっ|た|て|ます|ません)$/, "");
    add("typo", m.index, m.index + m[0].length, `ら抜き言葉かもしれません（「${stem}られ…」）`);
  }
  // かっこの閉じ忘れ・閉じすぎ
  const pairs: Record<string, string> = { "「": "」", "『": "』", "（": "）", "【": "】" };
  const closes = new Map(Object.entries(pairs).map(([o, c]) => [c, o]));
  const stack: { ch: string; index: number }[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (pairs[ch]) stack.push({ ch, index: i });
    else if (closes.has(ch)) {
      const k = stack.findLastIndex((s) => s.ch === closes.get(ch));
      if (k < 0) add("typo", i, i + 1, `「${ch}」に対応する「${closes.get(ch)}」がありません`);
      else stack.splice(k);
    }
  }
  for (const s of stack) add("typo", s.index, s.index + 1, `「${s.ch}」が閉じられていません`);
  // 小説の表記：三点リーダー・ダッシュは2つずつ、！？の後は全角スペース
  for (const m of text.matchAll(/(?<!…)…(?:……)*(?!…)/g)) if (m[0].length % 2) add("style", m.index, m.index + m[0].length, "三点リーダー（…）は2つずつ（……）使うのが一般的です");
  for (const m of text.matchAll(/(?<![―─])[―─](?:[―─][―─])*(?![―─])/g)) if (m[0].length % 2) add("style", m.index, m.index + m[0].length, "ダッシュ（―）は2つずつ（――）使うのが一般的です");
  for (const m of text.matchAll(/[！？!?]+(?=[^\s　」』）！？!?\n…―])/g)) add("style", m.index, m.index + m[0].length, "「！」「？」の後は、全角スペースを1つ空けるのが一般的です");
  for (const m of text.matchAll(/[!?]/g)) add("style", m.index, m.index + 1, `半角の「${m[0]}」です。小説では全角（${m[0] === "!" ? "！" : "？"}）が一般的です`);
  // 段落の頭の字下げ（セリフ・空行は除く）。字下げしている段落が多いのに、していない段落
  const paras = [...text.matchAll(/^(?!$)(.)/gm)];
  const indented = paras.filter((m) => m[1] === "　").length;
  if (indented >= 2 && indented >= paras.length / 2) {
    for (const m of paras) if (!/[　「『（―…\s]/.test(m[1])) add("style", m.index, m.index + 1, "この段落だけ字下げ（行頭の全角スペース）がありません");
  }
  return out;
}

/** ルビの読み（|漢字《かんじ》の「かんじ」）の範囲。傍点《《 》》の中は本文なので含めない */
function rubyReadings(text: string): [number, number][] {
  return [...text.matchAll(/(?<!《)《(?!《)([^《》\n]+)》(?!》)/g)].map((m) => [m.index + 1, m.index + 1 + m[1].length]);
}
const inRanges = (ranges: [number, number][], start: number, end: number) => ranges.some(([a, b]) => start >= a && end <= b);

/** text の i にある v が、word の一部として書かれているか */
function insideWord(text: string, i: number, v: string, word: string) {
  for (let off = word.indexOf(v); off >= 0; off = word.indexOf(v, off + 1)) if (i - off >= 0 && text.startsWith(word, i - off)) return true;
  return false;
}

/** 表記の決まりと違う書き方。正しい書き方の一部として出てくるもの（「一人」の決まりで「一人前」など）は除く */
export function findTerms(text: string, rules: TermRuleLite[]): ProofIssue[] {
  const out: ProofIssue[] = [];
  const ruby = rubyReadings(text);
  for (const r of rules) {
    for (const v of r.variants) {
      if (!v || v === r.preferred) continue;
      for (let i = text.indexOf(v); i >= 0; i = text.indexOf(v, i + v.length)) {
        // 正しい書き方の中に含まれている（「ハル」→「ハルカ」の決まりで、「ハルカ」の「ハル」など）
        if (insideWord(text, i, v, r.preferred) || inRanges(ruby, i, i + v.length)) continue;
        out.push({ kind: "term", start: i, end: i + v.length, message: `「${v}」は「${r.preferred}」と書く決まりです`, fix: r.preferred });
      }
    }
  }
  return out;
}

/** 2つの語の違い（1字の入れ替え・足し・抜け）が1つだけか */
function oneEditApart(a: string, b: string) {
  const x = [...a];
  const y = [...b];
  if (Math.abs(x.length - y.length) > 1 || a === b) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  if (x.length === y.length) return x.slice(i + 1).join("") === y.slice(i + 1).join("");
  const [long, short] = x.length > y.length ? [x, y] : [y, x];
  return long.slice(i + 1).join("") === short.slice(i).join("");
}

/** 人物名の打ち間違い：カタカナ3字以上の名前と、1字だけ違うカタカナの語 */
export function findNameTypos(text: string, names: string[]): ProofIssue[] {
  const kana = names.map((n) => n.trim()).filter((n) => /^[\p{Script=Katakana}ー]{3,}$/u.test(n));
  if (!kana.length) return [];
  const out: ProofIssue[] = [];
  const ruby = rubyReadings(text);
  for (const m of text.matchAll(/[\p{Script=Katakana}ー]{2,}/gu)) {
    if (kana.includes(m[0]) || inRanges(ruby, m.index, m.index + m[0].length)) continue;
    const near = kana.find((n) => oneEditApart(n, m[0]));
    if (near) out.push({ kind: "typo", start: m.index, end: m.index + m[0].length, message: `人物名「${near}」の打ち間違いかもしれません`, fix: near });
  }
  return out;
}

/** 全部のチェック。本文の順に並べる */
export function proofread(text: string, opts: { names?: string[]; terms?: TermRuleLite[] } = {}): ProofIssue[] {
  return [...findRepeats(text, opts.names), ...findEndings(text), ...findTypos(text), ...findTerms(text, opts.terms ?? []), ...findNameTypos(text, opts.names ?? [])].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  );
}
