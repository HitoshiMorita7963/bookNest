import { CalendarClock, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ContestStatus, FitState } from "@/server/services/contest";
import { ContestSheetButton, DeleteItemButton } from "./project-forms";

const STATE: Record<FitState, { label: string; cls: string }> = {
  ok: { label: "規定内", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  under: { label: "足りない", cls: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  over: { label: "超えている", cls: "bg-destructive/10 text-destructive" },
  none: { label: "規定なし", cls: "bg-muted text-muted-foreground" },
};

export function daysLeftText(d: number | null) {
  if (d == null) return null;
  if (d < 0) return `締切を${-d}日過ぎています`;
  if (d === 0) return "今日が締切";
  return `締切まであと${d}日`;
}

const range = (min: number | null, max: number | null, unit: string) =>
  min != null && max != null ? `${min.toLocaleString()}〜${max.toLocaleString()}${unit}` : min != null ? `${min.toLocaleString()}${unit}以上` : max != null ? `${max.toLocaleString()}${unit}以内` : "";

/** 応募先の一覧（作品の概要）。manage のときは追加・編集・削除のボタンを出す */
export function ContestList({ projectId, contests, manage }: { projectId: string; contests: ContestStatus[]; manage?: boolean }) {
  return (
    <ul className="space-y-2" aria-label="応募先">
      {contests.map((c) => {
        const days = daysLeftText(c.daysLeft);
        return (
          <li key={c.id} className="rounded-2xl border bg-card p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold">
                  <span className="truncate">{c.name}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-normal", STATE[c.state].cls)}>{STATE[c.state].label}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {c.cols}字×{c.rows}行
                  {range(c.minPages, c.maxPages, "枚") ? `・${range(c.minPages, c.maxPages, "枚")}` : ""}
                  {range(c.minChars, c.maxChars, "字") ? `・${range(c.minChars, c.maxChars, "字")}` : ""}
                  {c.deadline ? `・締切 ${c.deadline.replaceAll("-", "/")}` : ""}
                </p>
              </div>
              {manage ? (
                <>
                  <ContestSheetButton
                    projectId={projectId}
                    contest={{
                      id: c.id,
                      name: c.name,
                      cols: String(c.cols),
                      rows: String(c.rows),
                      minPages: c.minPages?.toString() ?? "",
                      maxPages: c.maxPages?.toString() ?? "",
                      minChars: c.minChars?.toString() ?? "",
                      maxChars: c.maxChars?.toString() ?? "",
                      deadline: c.deadline,
                      url: c.url ?? "",
                      note: c.note ?? "",
                    }}
                  />
                  <DeleteItemButton kind="contest" id={c.id} label={`応募先「${c.name}」`} />
                </>
              ) : null}
            </div>
            <p className="mt-2 text-sm tabular-nums">
              今の本文：<span className="font-semibold">{c.pages.toLocaleString()}枚</span>
              <span className="text-muted-foreground">（{c.cols}字×{c.rows}行）</span>・<span className="font-semibold">{c.chars.toLocaleString()}字</span>
            </p>
            {c.progress != null ? (
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${c.name}の進み具合`} aria-valuenow={Math.round(c.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className={cn("h-full rounded-full", c.state === "over" ? "bg-destructive" : "bg-primary")} style={{ width: `${c.progress * 100}%` }} />
              </div>
            ) : null}
            <ul className="mt-1 flex flex-wrap gap-x-3 text-xs">
              {c.checks
                .filter((x) => x.state !== "ok")
                .map((x) => (
                  <li key={x.label} className={x.state === "over" ? "text-destructive" : "text-amber-700 dark:text-amber-300"}>
                    {x.label}：{x.message}
                  </li>
                ))}
              {days ? (
                <li className={cn("flex items-center gap-1", c.daysLeft! < 0 ? "text-muted-foreground" : c.daysLeft! <= 14 ? "font-semibold text-destructive" : "text-muted-foreground")}>
                  <CalendarClock className="size-3.5" aria-hidden /> {days}
                </li>
              ) : null}
            </ul>
            {manage && (c.note || c.url) ? (
              <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                {c.note ? <p className="prose-note">{c.note}</p> : null}
                {c.url ? (
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                    募集要項 <ExternalLink className="size-3" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
