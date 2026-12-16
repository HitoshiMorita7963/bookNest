"use client";

/**
 * プロットタブ：Excel・CSV で書き出す／取り込む
 * ファイルを選ぶ → 確認（作る・更新する件数と誤り） → 取り込む → マップ・5W1H に反映
 */
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileDown, FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import { PLOT_SHEET_COLUMNS, PLOT_SHEET_NAME } from "@/lib/plot-sheet";
import { FLOW_SHEET_COLUMNS, FLOW_SHEET_NAME } from "@/lib/flow-sheet";
import { importPlotFileAction, previewPlotFileAction } from "@/server/actions/creative";
import type { PlotFileResult } from "@/server/services/plot-sheet";

const count = (label: string, c: { created: number; updated: number }) =>
  c.created || c.updated ? `${label}：${[c.created ? `新しく ${c.created}` : "", c.updated ? `更新 ${c.updated}` : ""].filter(Boolean).join("・")}` : null;

/** 「プロット 3行目：」 */
const where = (x: { row: number; sheet?: string }) => [x.sheet, x.row ? `${x.row}行目` : ""].filter(Boolean).join(" ") + (x.sheet || x.row ? "：" : "");

export function PlotImportButtons({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<PlotFileResult | null>(null);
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
      const res = await previewPlotFileAction(projectId, form(f));
      if (!res.ok) return void toast.error(res.error);
      setCheck(res.data);
    });
  };
  const doImport = () =>
    file &&
    start(async () => {
      const res = await importPlotFileAction(projectId, form(file));
      if (!res.ok) return void toast.error(res.error);
      toast.success("取り込みました");
      setOpen(false);
      setFile(null);
      setCheck(null);
      router.refresh();
    });

  const lines = check ? [count("章", check.chapters), count("シーン", check.scenes), check.links ? `つながり：${check.links}` : null, count("全体の流れ", check.events)].filter(Boolean) : [];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Excel・CSV：</span>
        <Button type="button" variant="outline" size="sm" aria-label="Excel・CSV から取り込む" onClick={() => setOpen(true)}>
          <FileUp /> 取り込む
        </Button>
        <Button asChild variant="outline" size="sm">
          <a aria-label="Excel に書き出す" href={`/api/projects/${projectId}/plot-sheet`} download>
            <FileDown /> 書き出す
          </a>
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent title="プロットを取り込む" description={`Excel の「${PLOT_SHEET_NAME}」と「${FLOW_SHEET_NAME}」（全体の流れ）のシートを、まとめて取り込みます`}>
          <div className="space-y-4 text-sm">
            <p className="text-muted-foreground">
              「Excel に書き出す」で今のプロットを書き出し、Excel で直したり行を足したりして取り込むのがかんたんです。同じ名前の章・シーン・イベントは書いてあるセルだけ上書きし、表にないものは消えません。
            </p>
            <details className="rounded-xl border bg-muted/30 p-3">
              <summary className="cursor-pointer font-medium">「{PLOT_SHEET_NAME}」シートの形（1行＝1シーン）</summary>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {PLOT_SHEET_COLUMNS.map((c) => (
                  <li key={c.key}>
                    <span className="font-medium text-foreground">{c.header}</span>
                    {c.help ? `：${c.help}` : ""}
                  </li>
                ))}
                <li>シーンが空の行は、章そのもののプロット。空のセルは今のまま。</li>
                <li>感情・つながりは、セルの中で改行（Alt＋Enter）して1行に1つ。</li>
              </ul>
            </details>
            <details className="rounded-xl border bg-muted/30 p-3">
              <summary className="cursor-pointer font-medium">「{FLOW_SHEET_NAME}」シートの形（1行＝1つの出来事）</summary>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {FLOW_SHEET_COLUMNS.map((c) => (
                  <li key={c.key}>
                    <span className="font-medium text-foreground">{c.header}</span>
                    {c.help ? `：${c.help}` : ""}
                  </li>
                ))}
              </ul>
            </details>
            <p className="text-muted-foreground">この2つの名前のシートだけを読み、ほかのシートは取り込みません。CSV は「{PLOT_SHEET_NAME}」の表として読みます。</p>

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
