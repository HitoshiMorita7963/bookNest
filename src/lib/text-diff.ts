/**
 * 本文の版の見比べ：段落（行）ごとに比べ、書き換えた段落は字ごとに比べる。
 * 長すぎて比べきれないときは、段落ごと「消した・足した」として出す。
 */
export type DiffOp = "same" | "add" | "del";
export interface DiffPart {
  op: DiffOp;
  text: string;
}

/** 最長共通部分列で a → b の差分を作る（要素は文字列） */
function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean, trimTail = true): { op: DiffOp; a?: T; b?: T }[] {
  // 前後の同じ部分は先に除く（表を小さくする）。字ごとのときは後ろをそろえない（足した文の「。」が前にずれて見えるため）
  let head = 0;
  while (head < a.length && head < b.length && eq(a[head], b[head])) head++;
  let tail = 0;
  while (trimTail && tail < a.length - head && tail < b.length - head && eq(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
  const A = a.slice(head, a.length - tail);
  const B = b.slice(head, b.length - tail);
  const n = A.length;
  const m = B.length;
  const mid: { op: DiffOp; a?: T; b?: T }[] = [];
  if (n * m > 4_000_000) {
    A.forEach((x) => mid.push({ op: "del", a: x }));
    B.forEach((y) => mid.push({ op: "add", b: y }));
  } else {
    const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = eq(A[i], B[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (eq(A[i], B[j])) {
        mid.push({ op: "same", a: A[i], b: B[j] });
        i++;
        j++;
      } else if (t[i + 1][j] >= t[i][j + 1]) mid.push({ op: "del", a: A[i++] });
      else mid.push({ op: "add", b: B[j++] });
    }
    while (i < n) mid.push({ op: "del", a: A[i++] });
    while (j < m) mid.push({ op: "add", b: B[j++] });
  }
  return [...a.slice(0, head).map((x) => ({ op: "same" as const, a: x, b: x })), ...mid, ...a.slice(a.length - tail).map((x) => ({ op: "same" as const, a: x, b: x }))];
}

function push(out: DiffPart[], op: DiffOp, text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.op === op) last.text += text;
  else out.push({ op, text });
}

/** 段落に分ける。改行は段落の後ろに付けたまま（つなぐと元に戻る） */
const paragraphs = (t: string) => (t ? t.match(/[^\n]*\n|[^\n]+$/g)! : []);

/** before → after の差分。順につなぐと before（del と same）・after（add と same）に戻る */
export function diffText(before: string, after: string): DiffPart[] {
  const rows = lcs(paragraphs(before), paragraphs(after), (x, y) => x === y);
  const out: DiffPart[] = [];
  let k = 0;
  while (k < rows.length) {
    const r = rows[k];
    if (r.op === "same") {
      push(out, "same", r.a!);
      k++;
      continue;
    }
    // 消した段落と足した段落が並んでいれば、書き換えとして字ごとに比べる
    let delText = "";
    let addText = "";
    while (k < rows.length && rows[k].op !== "same") {
      if (rows[k].op === "del") delText += rows[k].a!;
      else addText += rows[k].b!;
      k++;
    }
    if (delText && addText && delText.length * addText.length <= 4_000_000) {
      for (const p of lcs([...delText], [...addText], (x, y) => x === y, false)) push(out, p.op, (p.op === "add" ? p.b : p.a)!);
    } else {
      push(out, "del", delText);
      push(out, "add", addText);
    }
  }
  return out;
}

/** 差分の字数（足した・消した） */
export function diffStats(parts: DiffPart[]) {
  let added = 0;
  let removed = 0;
  for (const p of parts) {
    const n = [...p.text.replace(/\n/g, "")].length;
    if (p.op === "add") added += n;
    else if (p.op === "del") removed += n;
  }
  return { added, removed };
}
