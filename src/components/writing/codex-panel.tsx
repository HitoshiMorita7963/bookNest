"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { BookUser, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { codexInText, type Codex, type CodexEntry } from "@/lib/codex";

/**
 * 執筆画面の「設定」パネル：本文に出てくる人物・世界観の設定を、書きながら見られるようにする。
 * 「すべて」にすると、本文に出てこないものも含めて全部を見られる。
 */
export function CodexPanel({ codex, content, projectId, onClose, onOpen, className }: { codex: Codex; content: string; projectId: string; onClose: () => void; onOpen: (href: string) => void; className?: string }) {
  const deferred = useDeferredValue(content);
  const found = useMemo(() => codexInText(deferred, codex), [deferred, codex]);
  const [all, setAll] = useState(false);
  const list: (CodexEntry & { count?: number })[] = all ? [...codex.characters.map((c) => ({ kind: "character" as const, ...c })), ...codex.world.map((w) => ({ kind: "world" as const, ...w }))] : found;
  const base = `/creative/projects/${projectId}`;
  return (
    <section className={cn("overflow-y-auto bg-card px-4 py-3", className)} aria-label="設定">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <BookUser className="size-4 text-primary" aria-hidden />
          <h2 className="flex-1 text-sm font-semibold">設定</h2>
          <Button variant="ghost" size="icon-sm" aria-label="設定パネルを閉じる" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="flex gap-1.5 text-sm" role="radiogroup" aria-label="表示する設定">
          <Chip on={!all} onClick={() => setAll(false)}>
            このシーンに出てくる {found.length}
          </Chip>
          <Chip on={all} onClick={() => setAll(true)}>
            すべて {codex.characters.length + codex.world.length}
          </Chip>
        </div>
        {list.length ? (
          <ul className="space-y-2">
            {list.map((x) => (
              <li key={`${x.kind}-${x.id}`} className="rounded-xl border bg-background p-3 text-sm">
                <div className="flex items-baseline gap-2">
                  <span aria-hidden>{x.kind === "character" ? "👤" : "🌍"}</span>
                  <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold hover:underline" onClick={() => onOpen(x.kind === "character" ? `${base}/characters/${x.id}` : `${base}/world`)}>
                    {x.kind === "character" ? x.name : x.title}
                  </button>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {x.kind === "character" ? x.role : x.category}
                    {x.count ? `・${x.count}回` : ""}
                  </span>
                </div>
                {x.kind === "character" ? (
                  <dl className="mt-1 space-y-0.5">
                    {(
                      [
                        ["年齢", x.age],
                        ["外見", x.appearance],
                        ["性格", x.personality],
                        ["口調", x.speechStyle],
                        ["目的", x.goal],
                      ] as const
                    ).map(([label, v]) =>
                      v ? (
                        <div key={label} className="flex gap-2">
                          <dt className="w-8 shrink-0 text-xs text-muted-foreground">{label}</dt>
                          <dd className="prose-note min-w-0 flex-1 text-[13px]">{v}</dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                ) : x.content ? (
                  <p className="prose-note mt-1 line-clamp-6 text-[13px]">{x.content}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {all ? "人物・世界観をまだ登録していません。" : "このシーンには、登録した人物・世界観の名前が出てきません（名前は2字以上のものを探します）。"}
          </p>
        )}
      </div>
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={cn("min-h-8 rounded-full border px-3 tabular-nums", on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent")}>
      {children}
    </button>
  );
}
