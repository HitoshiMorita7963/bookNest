"use client";

/**
 * Excel・CSV の書き出し・取り込みボタン（プロットタブ・人物タブで共通）
 * ファイルを選ぶ → 確認（作る・更新する件数と誤り） → 取り込む → 画面に反映
 */
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileDown, FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import type { ActionResult } from "@/lib/errors";

type Issue = { row: number; sheet?: string; message: string };
export interface SheetCheck {
  sheets: string[];
  ignored: string[];
  errors: Issue[];
  warnings: Issue[];
}

/** 「章：新しく 2・更新 1」 */
export const countLine = (label: string, c: { created: number; updated: number }) =>
  c.created || c.updated ? `${label}：${[c.created ? `新しく ${c.created}` : "", c.updated ? `更新 ${c.updated}` : ""].filter(Boolean).join("・")}` : null;

/** 「プロット 3行目：」 */
const where = (x: { row: number; sheet?: string }) => [x.sheet, x.row ? `${x.row}行目` : ""].filter(Boolean).join(" ") + (x.sheet || x.row ? "：" : "");

export function SheetImportButtons<R extends SheetCheck>({
  title,
  description,
  exportHref,
  help,
  preview,
  run,
  summary,
}: {
  title: string;
  description: string;
  exportHref: string;
  /** 表の形の説明 */
  help: ReactNode;
  preview: (form: FormData) => Promise<ActionResult<R>>;
  run: (form: FormData) => Promise<ActionResult<R>>;
  /** 確認画面に出す件数の行 */
  summary: (r: R) => (string | null)[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<R | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const form = (f: File) => {
    const fd = new FormData();
    fd.set("file", f);
    return fd;
  };
  const choose = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setCheck(null);
    start(async () => {
      const res = await preview(form(f));
      if (!res.ok) return void toast.error(res.error);
      setCheck(res.data);
    });
  };
  const doImport = () =>
    file &&
    start(async () => {
      const res = await run(form(file));
      if (!res.ok) return void toast.error(res.error);
      toast.success("取り込みました");
      setOpen(false);
      setFile(null);
      setCheck(null);
      router.refresh();
    });

  const lines = check ? summary(check).filter(Boolean) : [];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Excel・CSV：</span>
        <Button type="button" variant="outline" size="sm" aria-label="Excel・CSV から取り込む" onClick={() => setOpen(true)}>
          <FileUp /> 取り込む
        </Button>
        <Button asChild variant="outline" size="sm">
          <a aria-label="Excel に書き出す" href={exportHref} download>
            <FileDown /> 書き出す
          </a>
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent title={title} description={description}>
          <div className="space-y-4 text-sm">
            {help}

            <input ref={input} type="file" accept=".xlsx,.csv,.tsv,.txt" className="hidden" aria-label="取り込むファイル" onChange={(e) => choose(e.target.files?.[0])} />
            <Button type="button" variant="outline" className="w-full" onClick={() => input.current?.click()} disabled={pending}>
              <FileUp /> {file ? `選び直す（${file.name}）` : "ファイルを選ぶ"}
            </Button>

            {pending && !check ? (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> 読み込んでいます…
              </p>
            ) : null}
            {check ? (
              <section aria-label="取り込む内容の確認" className="space-y-2 rounded-xl border p-3">
                {check.errors.length ? (
                  <>
                    <p className="flex items-center gap-1.5 font-semibold text-destructive">
                      <AlertTriangle className="size-4" /> 取り込めない行があります（{check.errors.length}件）
                    </p>
                    <ul className="max-h-48 space-y-0.5 overflow-auto">
                      {check.errors.slice(0, 50).map((e, i) => (
                        <li key={i}>
                          {where(e)}
                          {e.message}
                        </li>
                      ))}
                    </ul>
                    <p className="text-muted-foreground">表を直して、選び直してください。</p>
                  </>
                ) : (
                  <p className="flex items-center gap-1.5 font-semibold text-primary">
                    <CheckCircle2 className="size-4" /> 取り込めます
                  </p>
                )}
                {check.sheets.length ? (
                  <p className="text-muted-foreground">
                    読むシート：{check.sheets.join("、")}
                    {check.ignored.length ? `／読まないシート：${check.ignored.join("、")}` : ""}
                  </p>
                ) : null}
                <ul>{lines.length ? lines.map((l) => <li key={l}>{l}</li>) : <li className="text-muted-foreground">取り込むものがありません</li>}</ul>
                {check.warnings.length ? (
                  <div className="text-muted-foreground">
                    <p>お知らせ（{check.warnings.length}件）{check.errors.length ? "" : "。このまま取り込めます"}</p>
                    <ul className="max-h-48 space-y-0.5 overflow-auto">
                      {check.warnings.map((w, i) => (
                        <li key={i}>
                          ※ {where(w)}
                          {w.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            ) : null}

            <Button type="button" className="w-full" disabled={!check || check.errors.length > 0 || pending} onClick={doImport}>
              {pending && check ? <Loader2 className="animate-spin" /> : null} 取り込む
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** 表の列の説明（折りたたみ） */
export function SheetColumnsHelp({ title, columns, extra }: { title: string; columns: { key: string; header: string; help: string }[]; extra?: ReactNode }) {
  return (
    <details className="rounded-xl border bg-muted/30 p-3">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <ul className="mt-2 space-y-1 text-muted-foreground">
        {columns.map((c) => (
          <li key={c.key}>
            <span className="font-medium text-foreground">{c.header}</span>
            {c.help ? `：${c.help}` : ""}
          </li>
        ))}
        {extra}
      </ul>
    </details>
  );
}
