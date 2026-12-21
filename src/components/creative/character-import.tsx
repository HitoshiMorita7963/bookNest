"use client";

/** 人物タブ：Excel・CSV で書き出す／取り込む（「人物」と「関係」のシート） */
import { CHARACTER_SHEET_COLUMNS, CHARACTER_SHEET_NAME, RELATION_SHEET_COLUMNS, RELATION_SHEET_NAME } from "@/lib/character-sheet";
import { importCharacterFileAction, previewCharacterFileAction } from "@/server/actions/creative";
import { SheetColumnsHelp, SheetImportButtons, countLine } from "./sheet-import";

export function CharacterImportButtons({ projectId }: { projectId: string }) {
  return (
    <SheetImportButtons
      title="人物を取り込む"
      description={`Excel の「${CHARACTER_SHEET_NAME}」と「${RELATION_SHEET_NAME}」のシートを、まとめて取り込みます`}
      exportHref={`/api/projects/${projectId}/character-sheet`}
      preview={(f) => previewCharacterFileAction(projectId, f)}
      run={(f) => importCharacterFileAction(projectId, f)}
      summary={(r) => [countLine("人物", r.characters), countLine("関係", r.relations)]}
      help={
        <>
          <p className="text-muted-foreground">
            「Excel に書き出す」で今の人物を書き出し、Excel で直したり行を足したりして取り込むのがかんたんです。同じ名前の人物は書いてあるセルだけ上書きし、表にない人物・関係は消えません。
          </p>
          <SheetColumnsHelp title={`「${CHARACTER_SHEET_NAME}」シートの形（1行＝1人）`} columns={CHARACTER_SHEET_COLUMNS} extra={<li>空のセルは今のまま。新しい名前の人物は最後に足します。</li>} />
          <SheetColumnsHelp title={`「${RELATION_SHEET_NAME}」シートの形（1行＝1本の関係）`} columns={RELATION_SHEET_COLUMNS} extra={<li>人物・相手・関係が同じ行は、メモを書き換えます。</li>} />
          <p className="text-muted-foreground">この2つの名前のシートだけを読み、ほかのシートは取り込みません。CSV は「{CHARACTER_SHEET_NAME}」の表として読みます。</p>
        </>
      }
    />
  );
}
