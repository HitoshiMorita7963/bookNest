"use client";

/** プロットタブ：Excel・CSV で書き出す／取り込む（「プロット」と「メインイベント」のシート） */
import { PLOT_SHEET_COLUMNS, PLOT_SHEET_NAME } from "@/lib/plot-sheet";
import { FLOW_SHEET_COLUMNS, FLOW_SHEET_NAME } from "@/lib/flow-sheet";
import { importPlotFileAction, previewPlotFileAction } from "@/server/actions/creative";
import { SheetColumnsHelp, SheetImportButtons, countLine } from "./sheet-import";

export function PlotImportButtons({ projectId }: { projectId: string }) {
  return (
    <SheetImportButtons
      title="プロットを取り込む"
      description={`Excel の「${PLOT_SHEET_NAME}」と「${FLOW_SHEET_NAME}」（全体の流れ）のシートを、まとめて取り込みます`}
      exportHref={`/api/projects/${projectId}/plot-sheet`}
      preview={(f) => previewPlotFileAction(projectId, f)}
      run={(f) => importPlotFileAction(projectId, f)}
      summary={(r) => [countLine("章", r.chapters), countLine("シーン", r.scenes), r.links ? `つながり：${r.links}` : null, countLine("全体の流れ", r.events)]}
      help={
        <>
          <p className="text-muted-foreground">
            「Excel に書き出す」で今のプロットを書き出し、Excel で直したり行を足したりして取り込むのがかんたんです。同じ名前の章・シーン・イベントは書いてあるセルだけ上書きし、表にないものは消えません。
          </p>
          <SheetColumnsHelp
            title={`「${PLOT_SHEET_NAME}」シートの形（1行＝1シーン）`}
            columns={PLOT_SHEET_COLUMNS}
            extra={
              <>
                <li>シーンが空の行は、章そのもののプロット。空のセルは今のまま。</li>
                <li>感情・つながりは、セルの中で改行（Alt＋Enter）して1行に1つ。</li>
              </>
            }
          />
          <SheetColumnsHelp title={`「${FLOW_SHEET_NAME}」シートの形（1行＝1つの出来事）`} columns={FLOW_SHEET_COLUMNS} />
          <p className="text-muted-foreground">この2つの名前のシートだけを読み、ほかのシートは取り込みません。CSV は「{PLOT_SHEET_NAME}」の表として読みます。</p>
        </>
      }
    />
  );
}
