"use client";

/**
 * 作品のデータを取り込む画面：テキストを貼るか、ファイル（.md / .txt）を選ぶ → 確認 → 取り込む
 */
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";
import { IMPORT_SAMPLE } from "@/lib/project-import";
import { importProjectAction, previewProjectImportAction } from "@/server/actions/creative";
import type { ProjectImportResult } from "@/server/services/project-import";

const ROWS: { key: keyof ProjectImportResult; label: string }[] = [
  { key: "characters", label: "人物" },
  { key: "world", label: "世界観" },
  { key: "plots", label: "全体の流れ" },
  { key: "chapters", label: "章" },
  { key: "scenes", label: "シーン" },
  { key: "notes", label: "メモ" },
];

function Summary({ r, isNew }: { r: ProjectImportResult; isNew: boolean }) {
  const lines: string[] = [];
  if (r.project) lines.push(isNew ? "作品：新しく作る" : "作品情報：更新");
  for (const { key, label } of ROWS) {
    const c = r[key] as { created: number; updated: number };
    if (c.created || c.updated) lines.push(`${label}：${[c.created ? `新しく ${c.created}` : "", c.updated ? `更新 ${c.updated}` : ""].filter(Boolean).join("・")}`);
  }
  if (r.relationships) lines.push(`人物の関係：${r.relationships}`);
  if (r.sceneLinks) lines.push(`シーンのつながり：${r.sceneLinks}`);
  return (
    <ul className="space-y-0.5 text-sm">
      {lines.length ? lines.map((l) => <li key={l}>{l}</li>) : <li className="text-muted-foreground">取り込むものがありません</li>}
    </ul>
  );
}

export function ProjectImportForm({ projectId, projectTitle }: { projectId: string | null; projectTitle?: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ text: string; r: ProjectImportResult } | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const checked = result && result.text === text ? result.r : null;

  const preview = (t = text) =>
    start(async () => {
      const res = await previewProjectImportAction(projectId, t);
      if (!res.ok) return void toast.error(res.error);
      setResult({ text: t, r: res.data });
    });

  const doImport = () =>
    start(async () => {
      const res = await importProjectAction(projectId, text);
      if (!res.ok) return void toast.error(res.error);
      toast.success("取り込みました");
      router.push(`/creative/projects/${res.data.projectId}`);
      router.refresh();
    });

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2_000_000) return void toast.error("ファイルが大きすぎます（2MBまで）");
    const t = await f.text();
    setText(t);
    preview(t);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {projectId ? (
          <>「{projectTitle}」に取り込みます。同じ名前の人物・章・シーンなどは、書いてある項目だけ上書きします。書いていないものは消えません。</>
        ) : (
          <>テキストから新しい作品を作ります。「# 作品」の「タイトル：」が必要です。</>
        )}
      </p>

      <div className="flex flex-wrap gap-2">
        <input ref={fileRef} type="file" accept=".md,.txt,text/plain,text/markdown" className="hidden" aria-label="取り込むファイル" onChange={(e) => onFile(e.target.files?.[0])} />
        <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
          <FileUp /> ファイルを選ぶ
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setText(IMPORT_SAMPLE)} disabled={!!text.trim()}>
          見本を入れる
        </Button>
      </div>

      <Textarea
        aria-label="取り込むテキスト"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={14}
        className="font-mono text-sm"
        placeholder={"# 人物\n\n## ハル\n役割：主人公\n\n# 本文\n\n## 第1章\n\n### 灯台にて\n何を：…"}
      />

      <details className="rounded-xl border bg-muted/30 p-3 text-sm">
        <summary className="cursor-pointer font-medium">書き方（形式）</summary>
        <div className="mt-2 space-y-2 text-muted-foreground">
          <p>「# 大見出し」で種類を分け、その下に「## 名前」で1つずつ書きます。本文は「## 章」の下に「### シーン」です。</p>
          <ul className="list-disc space-y-1 pl-5">
            <li># 作品：タイトル・一行あらすじ・あらすじ・テーマ・ジャンル・状態</li>
            <li># 人物：役割・年齢・見た目・性格・背景・目的・葛藤・口調・メモ・関係（「- 相手：関係（メモ）」を並べる）</li>
            <li># 世界観：分類・内容</li>
            <li># 全体の流れ：状態・概要・メモ</li>
            <li># 本文：何を・いつ・どこで・誰が・なぜ・どのように・感情・状態・つながり・本文</li>
            <li># メモ：分類・状態・タグ・内容</li>
          </ul>
          <p>感情は「- ハル：不安・焦り → 決意（きっかけ） → 安堵」、つながりは「- 伏線 → シーン名：メモ」のように、次の行から「- 」で並べます。</p>
          <p>長い文章は次の行に続けて書けます。本文のように空行を含む文章は ``` で囲みます。</p>
          <p>大見出しがなければ、プロットだけ（# 章 → ## シーン）として読みます。</p>
        </div>
      </details>

      {checked ? (
        <section aria-label="取り込む内容の確認" className="space-y-3 rounded-xl border p-3">
          {checked.errors.length ? (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 font-semibold text-destructive">
                <AlertTriangle className="size-4" /> 取り込めない行があります（{checked.errors.length}件）
              </p>
              <ul className="max-h-56 space-y-0.5 overflow-auto text-sm">
                {checked.errors.slice(0, 50).map((e, i) => (
                  <li key={i}>
                    {e.line ? `${e.line}行目：` : ""}
                    {e.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="flex items-center gap-1.5 font-semibold text-primary">
              <CheckCircle2 className="size-4" /> 取り込めます
            </p>
          )}
          <Summary r={checked} isNew={!projectId} />
          {checked.warnings.length ? (
            <ul className="space-y-0.5 text-sm text-muted-foreground">
              {checked.warnings.map((w) => (
                <li key={w}>※ {w}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" disabled={!text.trim() || pending} onClick={() => preview()}>
          {pending && !checked ? <Loader2 className="animate-spin" /> : null} 確認する
        </Button>
        <Button type="button" className="flex-1" disabled={!checked || checked.errors.length > 0 || pending} onClick={doImport}>
          {pending && checked ? <Loader2 className="animate-spin" /> : null} 取り込む
        </Button>
      </div>
    </div>
  );
}
