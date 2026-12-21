"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ChevronLeft, History, Loader2, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { diffStats, diffText } from "@/lib/text-diff";
import { deleteSnapshotAction, getSnapshotAction, keepBeforeRestoreAction, listSnapshotsAction, saveSnapshotAction } from "@/server/actions/creative";

interface SnapRow {
  id: string;
  chars: number;
  kind: string;
  label: string | null;
  createdAt: string;
}
const KIND_LABEL: Record<string, string> = { auto: "自動", manual: "手で残した", restore: "戻す前" };

/**
 * 本文の版：残した版の一覧、今の本文との見比べ、版に戻す。
 * 版に戻すときは、今の本文も「戻す前の本文」として残す（取り消せるように）
 */
export function SnapshotPanel({ sceneId, content, flush, onRestore, onClose }: { sceneId: string; content: string; flush: () => Promise<boolean>; onRestore: (text: string) => void; onClose: () => void }) {
  const [rows, setRows] = useState<SnapRow[] | null>(null);
  const [label, setLabel] = useState("");
  const [open, setOpen] = useState<(SnapRow & { content: string }) | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  async function load() {
    const res = await listSnapshotsAction(sceneId);
    if (res.ok) setRows(res.data);
    else toast.error(res.error);
  }
  useEffect(() => {
    let alive = true;
    void (async () => {
      await flush();
      const res = await listSnapshotsAction(sceneId);
      if (!alive) return;
      if (res.ok) setRows(res.data);
      else toast.error(res.error);
    })();
    return () => {
      alive = false;
    };
  }, [sceneId, flush]);

  const keep = () =>
    start(async () => {
      if (!(await flush())) return void toast.error("本文を保存できませんでした");
      const res = await saveSnapshotAction(sceneId, label || null);
      if (!res.ok) return void toast.error(res.error);
      setLabel("");
      toast.success("今の本文を版として残しました");
      await load();
    });

  const show = (r: SnapRow) =>
    start(async () => {
      const res = await getSnapshotAction(r.id);
      if (!res.ok) return void toast.error(res.error);
      setConfirm(false);
      setOpen({ ...r, content: res.data.content });
    });

  const restore = () =>
    start(async () => {
      if (!open) return;
      if (!(await flush())) return void toast.error("本文を保存できませんでした");
      const res = await keepBeforeRestoreAction(sceneId, content);
      if (!res.ok) return void toast.error(res.error);
      onRestore(open.content);
      toast.success("この版に戻しました（戻す前の本文も版に残しています）");
      setOpen(null);
      await load();
    });

  const remove = () =>
    start(async () => {
      if (!open) return;
      const res = await deleteSnapshotAction(open.id);
      if (!res.ok) return void toast.error(res.error);
      setOpen(null);
      await load();
    });

  return (
    <section className="max-h-[55dvh] shrink-0 overflow-y-auto border-t bg-card px-4 py-3" aria-label="本文の版">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center gap-2">
          {open ? (
            <Button variant="ghost" size="icon-sm" aria-label="版の一覧へ戻る" onClick={() => setOpen(null)}>
              <ChevronLeft />
            </Button>
          ) : (
            <History className="size-4 text-primary" aria-hidden />
          )}
          <h2 className="flex-1 text-sm font-semibold">{open ? `${when(open.createdAt)} の版と今の本文` : "本文の版"}</h2>
          <Button variant="ghost" size="icon-sm" aria-label="版のパネルを閉じる" onClick={onClose}>
            <X />
          </Button>
        </div>

        {open ? (
          <SnapshotDiff snap={open} current={content} confirm={confirm} pending={pending} onAsk={() => setConfirm(true)} onRestore={restore} onRemove={remove} />
        ) : (
          <>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                keep();
              }}
            >
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="版の名前（なくてもよい）例：第一稿" aria-label="版の名前" maxLength={60} className="h-9" />
              <Button type="submit" size="sm" disabled={pending} className="shrink-0">
                今の本文を残す
              </Button>
            </form>
            <p className="text-xs text-muted-foreground">保存するときに、前の版から30分たっていれば前の本文を自動で残します（大きく消したときも）。自動の版は新しい40件まで、手で残した版は消えません。</p>
            {rows === null ? (
              <p className="flex items-center gap-1 text-sm text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> 読み込み中
              </p>
            ) : rows.length === 0 ? (
              <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">まだ版がありません。</p>
            ) : (
              <ul className="divide-y rounded-xl border" aria-label="版の一覧">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button type="button" disabled={pending} onClick={() => show(r)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent/50">
                      <span className="shrink-0 tabular-nums">{when(r.createdAt)}</span>
                      <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-xs", r.kind === "manual" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>{KIND_LABEL[r.kind] ?? r.kind}</span>
                      <span className="min-w-0 flex-1 truncate">{r.label}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.chars.toLocaleString()}字</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** 変わっていない部分がこれより長ければ、前後だけ見せて畳む */
const FOLD = 160;
const EDGE = 50;
function fold(text: string, first: boolean, last: boolean) {
  if (text.length <= FOLD) return text;
  const head = first ? "" : text.slice(0, EDGE);
  const tail = last ? "" : text.slice(-EDGE);
  const hidden = [...text.slice(head.length, text.length - tail.length)].length;
  return `${head}${head ? "\n" : ""}…（${hidden.toLocaleString()}字 同じ）…${tail ? "\n" : ""}${tail}`;
}

function when(iso: string) {
  return format(new Date(iso), "M/d HH:mm");
}

function SnapshotDiff({
  snap,
  current,
  confirm,
  pending,
  onAsk,
  onRestore,
  onRemove,
}: {
  snap: SnapRow & { content: string };
  current: string;
  confirm: boolean;
  pending: boolean;
  onAsk: () => void;
  onRestore: () => void;
  onRemove: () => void;
}) {
  // 版 → 今の本文 の向きで見せる（緑が版のあとに書き足したところ、赤が版のあとで消したところ）
  const parts = useMemo(() => diffText(snap.content, current), [snap.content, current]);
  const { added, removed } = diffStats(parts);
  const same = !added && !removed;
  const [full, setFull] = useState(false);
  const folded = !full && parts.some((p) => p.op === "same" && p.text.length > FOLD);
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {snap.label ? <span className="mr-2 font-semibold text-foreground">{snap.label}</span> : null}
        {same ? (
          "今の本文と同じです"
        ) : (
          <>
            この版のあとで <span className="text-emerald-700 dark:text-emerald-300">+{added.toLocaleString()}字</span> 書き足し、<span className="text-destructive">−{removed.toLocaleString()}字</span> 消しました
          </>
        )}
      </p>
      <div className="max-h-[30dvh] overflow-y-auto rounded-xl border bg-background p-3 font-serif text-sm leading-7 whitespace-pre-wrap" aria-label="版との違い">
        {parts.map((p, i) =>
          p.op === "same" ? (
            <span key={i}>{full ? p.text : fold(p.text, i === 0, i === parts.length - 1)}</span>
          ) : p.op === "add" ? (
            <ins key={i} className="bg-emerald-100 text-emerald-900 no-underline dark:bg-emerald-950 dark:text-emerald-100">
              {p.text}
            </ins>
          ) : (
            <del key={i} className="bg-destructive/10 text-destructive">
              {p.text}
            </del>
          ),
        )}
      </div>
      {folded || full ? (
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => setFull((v) => !v)}>
          {full ? "変わったところの近くだけ見る" : "全文を見る"}
        </button>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {confirm ? (
          <>
            <span className="text-sm">本文をこの版に戻しますか？今の本文も版として残ります。</span>
            <Button size="sm" disabled={pending || same} onClick={onRestore}>
              <RotateCcw /> 戻す
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={pending || same} onClick={onAsk}>
            <RotateCcw /> この版に戻す
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={pending} onClick={onRemove} className="ml-auto text-muted-foreground">
          <Trash2 /> この版を消す
        </Button>
      </div>
    </div>
  );
}
