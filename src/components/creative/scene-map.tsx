"use client";

/**
 * プロットのマップ：シーンを本文の順番に「一本の糸」でつなぎ、
 * 作者が足したつながり（伏線→回収・原因→結果・対比・回想 など）を色つきの線で重ねる。
 * 広い画面は全体を見渡す図、スマートフォンは縦一列（scene-map-phone.tsx）。
 * シーンをタップすると、そのシーンのプロット・本文へ移動したり、ほかのシーンとつなげたりできる。
 */
import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ClipboardList, Link2, Maximize2, Minus, PenLine, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { linkScenesAction, unlinkScenesAction } from "@/server/actions/creative";
import { DeleteItemButton, SceneSheetButton } from "@/components/creative/project-forms";
import { SCENE_LINK_KINDS, SCENE_LINK_LABEL, type SceneLinkKind } from "@/lib/scene-links";
import type { SceneMapLink, SceneMapNode } from "@/server/services/scene-map";
import { KIND_COLOR, chapterColor } from "./scene-map-colors";
import { PhoneSceneMap } from "./scene-map-phone";

const W = 140;
const H = 54;
const GAP_X = 50;
const GAP_Y = 70;

function subscribeWide(cb: () => void) {
  const m = window.matchMedia("(min-width: 768px)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** 本文の順番に、行ごとに折り返して並べる（行ごとに向きを変え、糸が途切れないようにする） */
function snake(count: number, cols: number) {
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const k = i % cols;
    const col = row % 2 === 0 ? k : cols - 1 - k;
    return { x: col * (W + GAP_X), y: row * (H + GAP_Y) };
  });
}

export function SceneMap({ projectId, nodes, links: allLinks }: { projectId: string; nodes: SceneMapNode[]; links: SceneMapLink[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const [connecting, setConnecting] = useState(false);
  /** この種類の線だけを見る（null はすべて） */
  const [only, setOnly] = useState<SceneLinkKind | null>(null);
  const links = useMemo(() => (only ? allLinks.filter((l) => l.kind === only) : allLinks), [allLinks, only]);
  const [target, setTarget] = useState("");
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);

  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia("(min-width: 768px)").matches, () => false);
  const cols = Math.max(1, Math.min(nodes.length, nodes.length <= 9 ? 3 : 4));
  const pos = useMemo(() => snake(nodes.length, cols), [nodes.length, cols]);
  const index = useMemo(() => new Map(nodes.map((n, i) => [n.id, i])), [nodes]);
  const rows = Math.ceil(nodes.length / cols);
  const pad = 60;
  // 右側は拡大・縮小ボタンの分あけておく
  const bounds = { x: -pad, y: -pad, w: cols * W + (cols - 1) * GAP_X + pad * 2 + 50, h: rows * H + (rows - 1) * GAP_Y + pad * 2 };

  /** 同じ向きに何本目の線か（種類の違うつながりを、重ならないように外側へずらして描く） */
  const lane = useMemo(() => {
    const seen = new Map<string, number>();
    return new Map(
      links.map((l) => {
        const key = `${l.fromId} ${l.toId}`;
        const n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        return [l.id, n] as const;
      }),
    );
  }, [links]);

  const sel = selected ? nodes.find((n) => n.id === selected) : undefined;
  const related = useMemo(() => {
    const set = new Set<string>();
    if (!selected) return set;
    set.add(selected);
    const i = index.get(selected) ?? -1;
    if (i > 0) set.add(nodes[i - 1].id);
    if (i >= 0 && i < nodes.length - 1) set.add(nodes[i + 1].id);
    for (const l of links) {
      if (l.fromId === selected) set.add(l.toId);
      if (l.toId === selected) set.add(l.fromId);
    }
    return set;
  }, [selected, index, nodes, links]);

  function zoom(f: number) {
    setView((v) => ({ ...v, scale: Math.max(0.4, Math.min(3, v.scale * f)) }));
  }
  function pick(id: string) {
    if (connecting && selected && id !== selected) {
      setTarget(id);
      return;
    }
    setConnecting(false);
    setTarget("");
    setSelected(id === selected ? null : id);
  }

  if (!nodes.length) return null;
  const center = (i: number) => ({ x: pos[i].x + W / 2, y: pos[i].y + H / 2 });
  /** 箱のふちまでの点（線を箱の外側で止める） */
  const edgePoint = (i: number, toward: { x: number; y: number }, extra = 0) => {
    const c = center(i);
    const dx = toward.x - c.x;
    const dy = toward.y - c.y;
    const t = Math.min((W / 2 + extra) / Math.max(1e-6, Math.abs(dx)), (H / 2 + extra) / Math.max(1e-6, Math.abs(dy)));
    return { x: c.x + dx * t, y: c.y + dy * t };
  };

  const panel = sel ? (
    <ScenePanel
      key={sel.id}
      projectId={projectId}
      node={sel}
      order={(index.get(sel.id) ?? 0) + 1}
      nodes={nodes}
      links={allLinks}
      connecting={connecting}
      target={target}
      onTarget={setTarget}
      onConnecting={(v) => {
        setConnecting(v);
        if (!v) setTarget("");
      }}
      onSelect={(id) => {
        setConnecting(false);
        setTarget("");
        setSelected(id);
      }}
    />
  ) : null;

  if (!wide) {
    return (
      <div className="space-y-3">
        <KindFilter links={allLinks} only={only} onOnly={setOnly} />
        <p className="text-sm text-muted-foreground">シーンをタップすると、つながる相手と、くわしい内容が開きます。右の線がつながりです。</p>
        <PhoneSceneMap nodes={nodes} links={links} selected={selected} target={target} connecting={connecting} onPick={pick} panel={panel} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <KindFilter links={allLinks} only={only} onOnly={setOnly} />
      <div className="relative overflow-hidden rounded-2xl border bg-card">
        <svg
          ref={svgRef}
          viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
          className="max-h-[70dvh] min-h-[220px] w-full touch-none select-none"
          style={{ aspectRatio: `${bounds.w} / ${bounds.h}` }}
          role="img"
          aria-label="シーンのつながりのマップ"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const unit = bounds.w / (svgRef.current?.clientWidth || 600);
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
            setView((v) => ({ ...v, tx: d.tx + (dx * unit) / v.scale, ty: d.ty + (dy * unit) / v.scale }));
          }}
          onPointerUp={() => {
            if (drag.current && !drag.current.moved && !connecting) setSelected(null);
            drag.current = null;
          }}
          onWheel={(e) => zoom(e.deltaY < 0 ? 1.1 : 0.9)}
        >
          <defs>
            <marker id="sm-thread" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--primary)" />
            </marker>
            {SCENE_LINK_KINDS.map((k) => (
              <marker key={k} id={`sm-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={KIND_COLOR[k]} />
              </marker>
            ))}
          </defs>
          <g transform={`translate(${bounds.x + bounds.w / 2} ${bounds.y + bounds.h / 2}) scale(${view.scale}) translate(${-(bounds.x + bounds.w / 2) + view.tx} ${-(bounds.y + bounds.h / 2) + view.ty})`}>
            {/* 一本の糸：本文の順番 */}
            {nodes.slice(1).map((n, k) => {
              const a = edgePoint(k, center(k + 1), 2);
              const b = edgePoint(k + 1, center(k), 6);
              const on = !selected || (related.has(n.id) && related.has(nodes[k].id) && (n.id === selected || nodes[k].id === selected));
              return <line key={`t${n.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--primary)" strokeWidth={2.5} opacity={on ? 0.55 : 0.12} markerEnd="url(#sm-thread)" />;
            })}
            {/* 作者が足したつながり */}
            {links.map((l) => {
              const i = index.get(l.fromId);
              const j = index.get(l.toId);
              if (i === undefined || j === undefined) return null;
              const ca = center(i);
              const cb = center(j);
              const dx = cb.x - ca.x;
              const dy = cb.y - ca.y;
              const d = Math.max(1, Math.hypot(dx, dy));
              // 糸と重ならないよう、外側にふくらませる（逆向きの線は反対側にふくらむ）
              const bend = 40 + d * 0.18 + (lane.get(l.id) ?? 0) * 56;
              const ctrl = { x: (ca.x + cb.x) / 2 - (dy / d) * bend, y: (ca.y + cb.y) / 2 + (dx / d) * bend };
              const a = edgePoint(i, ctrl, 2);
              const b = edgePoint(j, ctrl, 7);
              const on = !selected || l.fromId === selected || l.toId === selected;
              const mid = { x: 0.25 * a.x + 0.5 * ctrl.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * ctrl.y + 0.25 * b.y };
              return (
                <g key={l.id} opacity={on ? 1 : 0.12}>
                  <path d={`M${a.x},${a.y} Q${ctrl.x},${ctrl.y} ${b.x},${b.y}`} fill="none" stroke={KIND_COLOR[l.kind]} strokeWidth={2.2} strokeDasharray="6 4" markerEnd={`url(#sm-${l.kind})`} />
                  <text x={mid.x} y={mid.y} textAnchor="middle" dy="0.35em" fontSize={11} fontWeight={600} fill={KIND_COLOR[l.kind]} paintOrder="stroke" stroke="var(--card)" strokeWidth={4}>
                    {l.kind === "その他" ? short(l.note ?? "", 8) : l.kind}
                  </text>
                </g>
              );
            })}
            {/* シーン */}
            {nodes.map((n, i) => {
              const p = pos[i];
              const first = i === 0 || nodes[i - 1].chapterId !== n.chapterId;
              const dim = selected && !related.has(n.id);
              const isSel = selected === n.id;
              const isTarget = connecting && target === n.id;
              return (
                <g
                  key={n.id}
                  transform={`translate(${p.x} ${p.y})`}
                  opacity={dim ? 0.3 : 1}
                  className="cursor-pointer"
                  role="button"
                  aria-label={`${i + 1}. ${n.title}`}
                  aria-pressed={isSel}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (!drag.current?.moved) pick(n.id);
                    drag.current = null;
                  }}
                >
                  {first ? (
                    <text x={0} y={-10} fontSize={11} fontWeight={700} fill={chapterColor(n.chapterIndex)}>
                      📖 {short(n.chapterTitle, 14)}
                    </text>
                  ) : null}
                  <rect
                    width={W}
                    height={H}
                    rx={12}
                    fill="var(--card)"
                    stroke={isTarget ? KIND_COLOR.伏線 : isSel ? "var(--primary)" : chapterColor(n.chapterIndex)}
                    strokeWidth={isSel || isTarget ? 3.5 : 2}
                  />
                  <rect width={6} height={H - 16} x={0} y={8} rx={3} fill={chapterColor(n.chapterIndex)} />
                  <text x={14} y={22} fontSize={13} fontWeight={700} fill="var(--foreground)">
                    <tspan fill="var(--primary)">{i + 1}</tspan> {short(n.title, 8)}
                  </text>
                  <text x={14} y={41} fontSize={10} fill="var(--muted-foreground)">
                    {n.who.length ? short(n.who.join("・"), 12) : n.chars ? `${n.chars.toLocaleString()}字` : "未執筆"}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        <div className="absolute top-2 right-2 flex flex-col gap-1">
          <Button variant="outline" size="icon-sm" aria-label="拡大" onClick={() => zoom(1.25)}>
            <Plus />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="縮小" onClick={() => zoom(0.8)}>
            <Minus />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="全体表示" onClick={() => setView({ scale: 1, tx: 0, ty: 0 })}>
            <Maximize2 />
          </Button>
        </div>
        {connecting ? (
          <p className="absolute inset-x-2 top-2 mr-12 rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground shadow" role="status">
            つなげる先のシーンをタップしてください
          </p>
        ) : null}
      </div>

      {panel ?? (
        <p className="text-sm text-muted-foreground">シーンをタップすると、つながりの追加や、プロット・本文への移動ができます。ドラッグで移動、ボタンやホイールで拡大・縮小できます。</p>
      )}
    </div>
  );
}

/** 線の色の見方。タップすると、その種類の線だけを見られる */
function KindFilter({ links, only, onOnly }: { links: SceneMapLink[]; only: SceneLinkKind | null; onOnly: (k: SceneLinkKind | null) => void }) {
  const chip = (on: boolean) => cn("flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm", on ? "border-primary bg-primary/10 font-semibold" : "bg-card hover:bg-accent");
  const kinds = SCENE_LINK_KINDS.map((k) => ({ k, n: links.filter((l) => l.kind === k).length })).filter((x) => x.n || x.k === only);
  if (!kinds.length) return null;
  return (
    <div role="group" aria-label="見るつながりの種類" className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
      <button type="button" aria-pressed={!only} onClick={() => onOnly(null)} className={chip(!only)}>
        すべて
      </button>
      {kinds.map(({ k, n }) => (
        <button key={k} type="button" aria-pressed={only === k} title={SCENE_LINK_LABEL[k].label} onClick={() => onOnly(only === k ? null : k)} className={chip(only === k)}>
          <span className="h-1 w-4 rounded-full" style={{ background: KIND_COLOR[k] }} aria-hidden />
          {k} <span className="text-muted-foreground">{n}</span>
        </button>
      ))}
    </div>
  );
}

function ScenePanel({
  projectId,
  node,
  order,
  nodes,
  links,
  connecting,
  target,
  onTarget,
  onConnecting,
  onSelect,
}: {
  projectId: string;
  node: SceneMapNode;
  order: number;
  nodes: SceneMapNode[];
  links: SceneMapLink[];
  connecting: boolean;
  target: string;
  onTarget: (id: string) => void;
  onConnecting: (v: boolean) => void;
  onSelect: (id: string) => void;
}) {
  const [kind, setKind] = useState<SceneLinkKind>("伏線");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const byId = new Map(nodes.map((n, i) => [n.id, { ...n, n: i + 1 }]));
  const mine = links.filter((l) => l.fromId === node.id || l.toId === node.id);

  function connect() {
    if (!target) return;
    start(async () => {
      const res = await linkScenesAction({ fromId: node.id, toId: target, kind, note });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("シーンをつなげました");
      onConnecting(false);
      setNote("");
    });
  }
  function unlink(id: string) {
    start(async () => {
      const res = await unlinkScenesAction(id);
      if (!res.ok) toast.error(res.error);
    });
  }

  return (
    <section aria-label={`「${node.title}」のつながり`} className="space-y-3 rounded-2xl border bg-card p-4">
      <div>
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">
              {order}. 📖 {node.chapterTitle}
            </p>
            <h3 className="text-lg font-bold">{node.title}</h3>
          </div>
          <SceneSheetButton chapterId={node.chapterId} scene={{ id: node.id, title: node.title, status: node.status, summary: node.summary }} />
          <DeleteItemButton kind="scene" id={node.id} label={`シーン「${node.title}」`} />
        </div>
        {node.summary ? <p className="prose-note mt-1 line-clamp-3 text-[15px]">{node.summary}</p> : <p className="mt-1 text-sm text-muted-foreground">まだ「何を（出来事）」を書いていません。</p>}
        {node.who.length ? <p className="mt-1 text-sm text-muted-foreground">誰が：{node.who.join("、")}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href={`/creative/projects/${projectId}/plots?view=list&open=${node.id}`}>
            <ClipboardList /> プロットを書く
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/write/${node.id}`}>
            <PenLine /> {node.chars ? `本文（${node.chars.toLocaleString()}字）` : "本文を書く"}
          </Link>
        </Button>
        {!connecting ? (
          <Button size="sm" onClick={() => onConnecting(true)}>
            <Link2 /> ほかのシーンとつなげる
          </Button>
        ) : null}
      </div>

      {connecting ? (
        <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <p className="text-sm font-semibold">「{node.title}」から、どのシーンへつなげますか？</p>
          <div className="space-y-1">
            <label htmlFor="sm-target" className="text-sm">
              つなげる先（マップでタップしても選べます）
            </label>
            <NativeSelect id="sm-target" value={target} onChange={(e) => onTarget(e.target.value)}>
              <option value="">選んでください</option>
              {nodes
                .filter((n) => n.id !== node.id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {byId.get(n.id)?.n}. {n.title}（{n.chapterTitle}）
                  </option>
                ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <p className="text-sm">つながりの種類</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="つながりの種類">
              {SCENE_LINK_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  title={SCENE_LINK_LABEL[k].hint}
                  onClick={() => setKind(k)}
                  className={cn("h-9 rounded-full border px-3 text-sm", kind === k ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent")}
                >
                  {SCENE_LINK_LABEL[k].label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{SCENE_LINK_LABEL[kind].hint}</p>
          </div>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="メモ（例：灯台の鍵の伏線）" aria-label="つながりのメモ" />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onConnecting(false)}>
              やめる
            </Button>
            <Button className="flex-1" disabled={!target || pending} onClick={connect}>
              <Link2 /> つなげる
            </Button>
          </div>
        </div>
      ) : null}

      <div>
        <p className="text-sm font-semibold">つながり</p>
        {mine.length ? (
          <ul className="mt-1 divide-y">
            {mine.map((l) => {
              const out = l.fromId === node.id;
              const other = byId.get(out ? l.toId : l.fromId);
              if (!other) return null;
              return (
                <li key={l.id} className="flex items-center gap-2 py-1.5">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: KIND_COLOR[l.kind] }} aria-hidden />
                  <button type="button" onClick={() => onSelect(other.id)} className="min-w-0 flex-1 text-left text-sm hover:underline">
                    <span className="text-muted-foreground">{out ? "→" : "←"}</span> {other.n}. {other.title}
                    <span className="ml-1 text-xs text-muted-foreground">
                      {SCENE_LINK_LABEL[l.kind].label}
                      {l.note ? `：${l.note}` : ""}
                    </span>
                  </button>
                  <Button variant="ghost" size="icon-sm" aria-label={`「${other.title}」とのつながり（${l.kind}）を外す`} disabled={pending} onClick={() => unlink(l.id)}>
                    <X className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">本文の前後のシーンとは、一本の糸でつながっています。伏線や回想など、離れたシーンとのつながりを足しましょう。</p>
        )}
      </div>
    </section>
  );
}
