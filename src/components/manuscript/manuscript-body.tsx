import { Fragment } from "react";
import { bodyLines, parseInline } from "@/lib/manuscript";

/** 本文1行：ルビは <ruby>、傍点は圏点で表示する */
function Line({ line, index, marked, onPick }: { line: string; index: number; marked?: boolean; onPick?: (index: number) => void }) {
  if (!line.trim()) return <p className="ms-blank" aria-hidden data-line={index} />;
  return (
    <p data-line={index} className={marked ? "ms-mark" : undefined} onClick={onPick ? () => onPick(index) : undefined}>
      {marked ? (
        <span className="ms-mark-flag" aria-label="しおり" role="img">
          🔖
        </span>
      ) : null}
      {parseInline(line).map((s, i) =>
        "text" in s ? (
          <Fragment key={i}>{s.text}</Fragment>
        ) : "base" in s ? (
          <ruby key={i}>
            {s.base}
            <rp>（</rp>
            <rt>{s.ruby}</rt>
            <rp>）</rp>
          </ruby>
        ) : (
          <em key={i} className="ms-emph">
            {s.emphasis}
          </em>
        ),
      )}
    </p>
  );
}

/**
 * 原稿の本文。markLine の行にしおりの印を付ける。
 * onPick を渡すと、行を押したときにその行の番号（bodyLines の何行目か）を返す（しおりを置く場所を選ぶとき）
 */
export function ManuscriptBody({ content, markLine, onPick }: { content: string; markLine?: number | null; onPick?: (index: number) => void }) {
  return (
    <>
      {bodyLines(content).map((l, i) => (
        <Line key={i} line={l} index={i} marked={markLine === i} onPick={onPick} />
      ))}
    </>
  );
}
