"use client";

/**
 * スマートフォン用のプロットのマップ。
 * 全体を1画面に縮めると文字が読めないので、シーンを縦一列に読める大きさで並べ、ふつうにスクロールして見る。
 * - 左の縦線：本文の順番（一本の糸）
 * - 右の弧：作者が足したつながり。シーンを選ぶと、そのシーンのつながりだけが濃くなる
 * - 選んだシーンのすぐ下に、くわしい内容（panel）が開く（つながるシーンだけ並べるときは、線が隠れないよう一覧の下）
 */
import { Fragment, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { SCENE_LINK_KINDS } from "@/lib/scene-links";
import type { SceneMapLink, SceneMapNode } from "@/server/services/scene-map";
import { KIND_COLOR, chapterColor } from "./scene-map-colors";

/** 右の弧を描く幅 */
const GUTTER = 60;

export function PhoneSceneMap({
  nodes,
  links,
  selected,
  target,
  connecting,
  onPick,
  panel,
}: {
  nodes: SceneMapNode[];
  links: SceneMapLink[];
  selected: string | null;
  /** つなげる先として選んでいるシーン */
  target: string;
  connecting: boolean;
  onPick: (id: string) => void;
  panel: React.ReactNode;
}) {
  /** 選んだシーンと、つながるシーンだけを並べる（離れた相手も1画面に近い形で見える） */
  const [focus, setFocus] = useState(false);
  const focusing = focus && !!selected && !connecting;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number; y: Record<string, number> }>({ w: 0, h: 0, y: {} });

  // カードの位置を測って弧を描く（くわしい内容が開くと位置が変わるので、選び直すたびに測り直す）
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const top = el.getBoundingClientRect().top;
      const y: Record<string, number> = {};
      el.querySelectorAll<HTMLElement>("[data-scene]").forEach((c) => {
        const r = c.getBoundingClientRect();
        y[c.dataset.scene!] = r.top - top + r.height / 2;
      });
      setSize({ w: el.clientWidth, h: el.clientHeight, y });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [nodes, selected, focusing]);

  // 選んだシーン・つなげる先を選んだあとの元のシーンを、画面の上のほうに出す
  useEffect(() => {
    if (!selected) return;
    const el = focusing ? box.current?.parentElement : box.current?.querySelector(`[data-scene="${selected}"]`);
    el?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [selected, target, focusing]);

  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const chapters = nodes.filter((n, i) => i === 0 || nodes[i - 1].chapterId !== n.chapterId);
  const near = new Set([selected, ...links.filter((l) => l.fromId === selected || l.toId === selected).flatMap((l) => [l.fromId, l.toId])]);
  const shown = focusing ? nodes.filter((n) => near.has(n.id)) : nodes;
  const lanes = new Map<string, number>();

  const toggle =
    selected && near.size > 1 && !connecting ? (
      <Button type="button" variant="outline" className="w-full" aria-pressed={focus} onClick={() => setFocus(!focus)}>
        {focus ? "すべてのシーンを表示" : `つながる${near.size - 1}シーンだけ並べて見る`}
      </Button>
    ) : null;

  return (
    <div className="scroll-mt-20 space-y-3">
      {focusing ? (
        toggle
      ) : chapters.length > 1 ? (
        <NativeSelect
          aria-label="章へ移動"
          value=""
          onChange={(e) => document.getElementById(`sm-ch-${e.target.value}`)?.scrollIntoView({ block: "start", behavior: "smooth" })}
        >
          <option value="">章へ移動…</option>
          {chapters.map((c) => (
            <option key={c.chapterId} value={c.chapterId}>
              {c.chapterTitle}
            </option>
          ))}
        </NativeSelect>
      ) : null}

      <div ref={box} role="group" aria-label="シーンのつながりのマップ" className="relative">
        {/* 作者が足したつながり（右の弧） */}
        <svg width={size.w} height={size.h} className="pointer-events-none absolute inset-0" aria-hidden>
          <defs>
            {SCENE_LINK_KINDS.map((k) => (
              <marker key={k} id={`smp-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" fill={KIND_COLOR[k]} />
              </marker>
            ))}
          </defs>
          {links.map((l) => {
            const a = size.y[l.fromId];
            const b = size.y[l.toId];
            if (a === undefined || b === undefined) return null;
            if (focusing && l.fromId !== selected && l.toId !== selected) return null;
            const pair = [l.fromId, l.toId].sort().join(" ");
            const lane = lanes.get(pair) ?? 0;
            lanes.set(pair, lane + 1);
            const on = l.fromId === selected || l.toId === selected;
            const far = Math.abs(order.get(l.fromId)! - order.get(l.toId)!) / Math.max(6, nodes.length * 0.5);
            // 離れたシーンほど外側を通す。同じ2つのシーンの2本目からは少しずつ内・外にずらす
            const reach = Math.max(12, Math.min(GUTTER - 6, 18 + 32 * Math.min(1, far) + (far > 0.6 ? -8 : 8) * lane));
            const x = size.w - GUTTER + 2;
            const c = x + reach * 1.33;
            const down = b > a ? 1 : -1;
            const [ya, yb] = [a + down * (6 + lane * 4), b - down * (6 + lane * 4)];
            return (
              <path
                key={l.id}
                d={`M${x},${ya} C${c},${ya} ${c},${yb} ${x + 1},${yb}`}
                fill="none"
                stroke={KIND_COLOR[l.kind]}
                strokeWidth={on ? 2.6 : 1.4}
                opacity={on ? 1 : selected ? 0.1 : 0.45}
                markerEnd={`url(#smp-${l.kind})`}
              />
            );
          })}
        </svg>

        <div className="space-y-2">
          {shown.map((n, k) => {
            const i = order.get(n.id)!;
            const next = shown[k + 1];
            const isSel = selected === n.id;
            const color = chapterColor(n.chapterIndex);
            const mine = links.filter((l) => l.fromId === n.id || l.toId === n.id);
            // 選んでいるシーンとの関係（カードに種類を出す）
            const withSel = selected && !isSel ? mine.filter((l) => l.fromId === selected || l.toId === selected) : [];
            const dim = selected && !isSel && !withSel.length;
            return (
              <Fragment key={n.id}>
                {k === 0 || shown[k - 1].chapterId !== n.chapterId ? (
                  <h3 id={`sm-ch-${n.chapterId}`} className="scroll-mt-20 pt-3 text-sm font-bold" style={{ color }}>
                    📖 {n.chapterTitle}
                  </h3>
                ) : null}
                <div className="relative" style={{ marginRight: GUTTER }}>
                  {/* 一本の糸：次のシーンまで */}
                  {next && order.get(next.id) === i + 1 ? <span className="absolute top-1/2 left-[13px] h-[calc(100%+0.5rem)] w-0.5 bg-primary/35" aria-hidden /> : null}
                  <button
                    type="button"
                    data-scene={n.id}
                    aria-label={`${i + 1}. ${n.title}`}
                    aria-pressed={isSel}
                    onClick={() => onPick(n.id)}
                    className={cn("relative flex w-full scroll-mt-20 items-center gap-2 text-left", dim && "opacity-45")}
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 bg-background text-xs font-bold" style={{ borderColor: color }}>
                      {i + 1}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 rounded-xl border bg-card px-3 py-2",
                        isSel && "border-primary ring-2 ring-primary",
                        connecting && target === n.id && "border-amber-600 ring-2 ring-amber-600",
                      )}
                    >
                      <span className="line-clamp-2 text-[15px] leading-snug font-semibold">{n.title}</span>
                      {withSel.length ? (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {withSel.map((l) => (
                            <span key={l.id} className="rounded-full border bg-card px-1.5 text-xs font-semibold" style={{ borderColor: KIND_COLOR[l.kind], color: KIND_COLOR[l.kind] }}>
                              {l.toId === n.id ? "→ " : "← "}
                              {l.kind}
                            </span>
                          ))}
                        </span>
                      ) : n.who.length ? (
                        <span className="block truncate text-xs text-muted-foreground">{n.who.join("・")}</span>
                      ) : null}
                    </span>
                  </button>
                </div>
                {isSel && !focusing ? (
                  <div className="relative space-y-2">
                    {toggle}
                    {panel}
                  </div>
                ) : null}
              </Fragment>
            );
          })}
        </div>
      </div>
      {focusing ? panel : null}
    </div>
  );
}
