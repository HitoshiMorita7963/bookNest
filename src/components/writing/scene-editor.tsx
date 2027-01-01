"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Bookmark, BookUser, Check, ChevronLeft, ChevronRight, ClipboardList, CloudOff, Eye, History, Loader2, PenLine, Quote, Settings2, Sparkles, SpellCheck2, Volume2 } from "lucide-react";
import { PlanSummary } from "@/components/creative/plan-board";
import type { Plan } from "@/lib/plan";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/form-controls";
import { ManuscriptBody } from "@/components/manuscript/manuscript-body";
import { MANUSCRIPT_CSS } from "@/components/manuscript/manuscript-css";
import { SCENE_STATUSES, SCENE_STATUS_LABEL, type SceneStatus } from "@/lib/constants";
import { countChars, countLines } from "@/lib/manuscript";
import { isCopiedInput, writtenDiff } from "@/lib/written";
import { PAGE_FORMATS, formatPages, type PageFormat } from "@/lib/page-format";
import { cn } from "@/lib/utils";
import { clearBookmarkAction, saveSceneContentAction, setBookmarkAction, setSceneStatusAction } from "@/server/actions/creative";
import { bookmarkAnchor, bookmarkExcerpt, lineAt, lineStarts, locateBookmark } from "@/lib/bookmark";
import type { BookmarkView } from "@/server/services/bookmark";
import { PageFormatSelect } from "./page-format-select";
import { ProofreadPanel } from "./proofread-panel";
import { CodexPanel } from "./codex-panel";
import { PhrasePanel } from "./phrase-panel";
import { SnapshotPanel } from "./snapshot-panel";
import type { Codex } from "@/lib/codex";
import type { TermRuleLite } from "@/lib/proofread";
import { ReadAloudBar, useReadAloud } from "./read-aloud";
import { AiAssist, type AiInfo, type AiRequest } from "./ai-assist";

interface Neighbor {
  id: string;
  title: string;
  chapterTitle: string;
}
export interface SceneEditorProps {
  scene: { id: string; title: string; status: string; content: string; updatedAt: string };
  chapter: { id: string; title: string };
  project: { id: string; title: string };
  prev: Neighbor | null;
  next: Neighbor | null;
  ai: AiInfo;
  pageFormat: PageFormat;
  /** 作品の人物・世界観（本文に出てくるものを「設定」パネルに出す） */
  codex: Codex;
  /** 作品の表記の決まり（校正で使う） */
  terms: TermRuleLite[];
  /** ほかのシーンの行数（ページの形ごと）。作品全体のページ数に使う */
  otherLines: Record<PageFormat, number>;
  /** このシーンのプロット（5W1H・感情）。書きながら見られるようにする */
  plot?: { summary: string; plan: Plan; characters: { id: string; name: string }[] };
  /** 作品のしおり（ほかのシーンにあることもある） */
  bookmark?: BookmarkView | null;
  /** 開いたらしおりの場所を書く画面で出す（目次の「しおりから」から来たとき） */
  jumpToMark?: boolean;
}

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

/** 入力が止まってから保存するまでの時間 */
const AUTOSAVE_MS = 1200;
/** 漢字変換の途中は自動保存を待つ。ただし、これより長くは待たない */
const COMPOSING_WAIT_MS = 15_000;
const draftKey = (id: string) => `booknest:scene-draft:${id}`;
const VERTICAL_KEY = "booknest:write-vertical";
function readPref(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/** 保存できなかったときのために、書いている本文をこの端末にも退避しておく */
function readDraft(id: string): { content: string; at: number } | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeDraft(id: string, content: string) {
  try {
    localStorage.setItem(draftKey(id), JSON.stringify({ content, at: Date.now() }));
  } catch {
    // 容量不足・プライベートモードなどでは退避しない（サーバーへの保存は続ける）
  }
}
function clearDraft(id: string) {
  try {
    localStorage.removeItem(draftKey(id));
  } catch {}
}

/**
 * 選択範囲を記法で囲む（選択がなければ、記法を入れてカーソルを中に置く）。
 * execCommand を使うと、ブラウザの「元に戻す」が効く。
 */
function wrapSelection(el: HTMLTextAreaElement, before: string, after = "", back = 0) {
  el.focus();
  const { selectionStart: a, selectionEnd: b, value } = el;
  const sel = value.slice(a, b);
  const text = before + sel + after;
  if (!document.execCommand?.("insertText", false, text)) {
    el.setRangeText(text, a, b, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  // back：選択範囲を囲んだあと、末尾から何文字戻した位置にカーソルを置くか（ルビの《》の中など）
  const caret = sel ? a + text.length - back : a + before.length;
  el.setSelectionRange(caret, caret);
}
/** 本文の start〜end を text に置き換える。execCommand を使うと「元に戻す」が効く */
function replaceRange(el: HTMLTextAreaElement, start: number, end: number, text: string) {
  el.focus();
  el.setSelectionRange(start, end);
  if (!document.execCommand?.("insertText", false, text)) {
    el.setRangeText(text, start, end, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/**
 * 本文の start〜end を選び、その場所が見えるようにスクロールする。
 * テキスト欄はカーソルの位置まで自分でスクロールしないことがあるので、同じ形の見えない箱で高さを測る
 */
function selectAndReveal(el: HTMLTextAreaElement, start: number, end: number) {
  el.focus({ preventScroll: true });
  el.setSelectionRange(start, end);
  reveal(el, start);
}

/** 本文の start の位置が見えるようにスクロールする（選ばない・キーボードを出さない） */
function reveal(el: HTMLTextAreaElement, start: number) {
  const cs = getComputedStyle(el);
  const vertical = cs.writingMode.startsWith("vertical");
  const mirror = document.createElement("div");
  for (const p of ["fontFamily", "fontSize", "lineHeight", "letterSpacing", "paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "boxSizing", "writingMode"] as const) mirror.style[p] = cs[p];
  Object.assign(mirror.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", top: "0", left: "-9999px" });
  // 横書きは幅をそろえて高さを、縦書きは高さをそろえて幅を測る
  if (vertical) mirror.style.height = `${el.clientHeight}px`;
  else mirror.style.width = `${el.clientWidth}px`;
  mirror.textContent = el.value.slice(0, start) + "\u200b";
  document.body.append(mirror);
  const reach = vertical ? mirror.scrollWidth : mirror.scrollHeight;
  mirror.remove();
  if (vertical) {
    // 縦書きは右から左へ進む（scrollLeft は左へ行くほどマイナス）
    el.scrollLeft = -Math.max(0, reach - el.clientWidth / 3);
    return;
  }
  // パネルを開いていると、テキスト欄より外側の枠のほうが低いことがある。見えている高さで合わせる
  const box = el.parentElement;
  const visible = box ? Math.min(el.clientHeight, box.clientHeight) : el.clientHeight;
  const want = Math.max(0, reach - visible / 3);
  el.scrollTop = want;
  // テキスト欄が端まで行ききったら、残りは外側の枠でスクロールする
  if (box) box.scrollTop = want - el.scrollTop;
}

/** カーソルのある行の頭に全角スペースを入れる（すでにあれば何もしない） */
function indentLine(el: HTMLTextAreaElement) {
  el.focus();
  const { selectionStart: a, value } = el;
  const start = value.lastIndexOf("\n", a - 1) + 1;
  if (value[start] === "　") return;
  el.setSelectionRange(start, start);
  if (!document.execCommand?.("insertText", false, "　")) {
    el.setRangeText("　", start, start, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.setSelectionRange(a + 1, a + 1);
}

const TOOLS: { label: string; title: string; run: (el: HTMLTextAreaElement) => void }[] = [
  { label: "ルビ", title: "ルビ：|漢字《かんじ》", run: (el) => (el.selectionStart === el.selectionEnd ? wrapSelection(el, "《", "》") : wrapSelection(el, "|", "《》", 1)) },
  { label: "傍点", title: "傍点：《《強調》》", run: (el) => wrapSelection(el, "《《", "》》") },
  { label: "「」", title: "かぎかっこ", run: (el) => wrapSelection(el, "「", "」") },
  { label: "『』", title: "二重かぎかっこ（作品名・会話の中の会話など）", run: (el) => wrapSelection(el, "『", "』") },
  { label: "字下げ", title: "行の頭に全角スペース", run: indentLine },
  { label: "……", title: "三点リーダー2つ", run: (el) => wrapSelection(el, "……") },
  { label: "――", title: "ダッシュ2つ", run: (el) => wrapSelection(el, "――") },
];

export function SceneEditor({ scene, chapter, project, prev, next, ai, pageFormat, otherLines, codex, terms, plot, bookmark = null, jumpToMark = false }: SceneEditorProps) {
  const [codexOpen, setCodexOpen] = useState(false);
  const [phrases, setPhrases] = useState(false);
  const [format, setFormat] = useState(pageFormat);
  const { cols } = PAGE_FORMATS[format];
  const [showPlot, setShowPlot] = useState(false);
  const router = useRouter();
  const [content, setContent] = useState(scene.content);
  const [status, setStatus] = useState(scene.status);
  const [save, setSave] = useState<SaveState>("saved");
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [mark, setMark] = useState<BookmarkView | null>(bookmark);
  const [markOpen, setMarkOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  // 縦書き：書く画面・プレビューの両方。この端末に覚える（ブラウザだけで描画するので localStorage を直接読める）
  const [vertical, setVerticalState] = useState(() => readPref(VERTICAL_KEY) === "1");
  const setVertical = (v: boolean) => {
    setVerticalState(v);
    writePref(VERTICAL_KEY, v ? "1" : "0");
  };
  const [conflict, setConflict] = useState<{ content: string; updatedAt: string } | null>(null);
  // 前回この端末で保存しきれなかった下書きがあれば知らせる（ブラウザだけで描画するので localStorage を直接読める）
  const [aiRequest, setAiRequest] = useState<AiRequest | null>(null);
  const [proof, setProof] = useState(false);
  const [history, setHistory] = useState(false);
  const reader = useReadAloud({
    onSentence: (c) => area.current && reveal(area.current, c.start),
    onStop: (pos) => area.current?.setSelectionRange(pos, pos),
  });
  const names = useMemo(() => plot?.characters.map((c) => c.name) ?? [], [plot]);
  const [draft, setDraft] = useState<{ content: string; at: number } | null>(() => {
    const d = readDraft(scene.id);
    return d && d.content !== scene.content ? d : null;
  });

  const area = useRef<HTMLTextAreaElement>(null);
  const contentRef = useRef(scene.content);
  const savedRef = useRef(scene.content);
  const baseRef = useRef<string | null>(scene.updatedAt);
  const saving = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  /** 前の保存のあとに、貼り付けなどで増えた字数（「書いた字数」から除く） */
  const copied = useRef(0);
  /** 次の入力は貼り付け、または前の版に戻したもの */
  const copyNext = useRef(false);

  const deferred = useDeferredValue(content);
  const chars = useMemo(() => countChars(deferred), [deferred]);
  const lines = useMemo(() => countLines(deferred, cols), [deferred, cols]);
  const startChars = useMemo(() => countChars(scene.content), [scene.content]);
  // しおりがこのシーンにあれば、今の本文での位置と、プレビューの何行目か
  const markHere = mark?.sceneId === scene.id ? mark : null;
  const markPos = useMemo(() => (markHere ? locateBookmark(deferred, markHere.pos, markHere.anchor) : null), [deferred, markHere]);
  const markLine = useMemo(() => (markPos === null ? null : lineAt(lineStarts(deferred), markPos)), [deferred, markPos]);

  const doSave = useCallback(
    async (force = false): Promise<boolean> => {
      if (saving.current) await saving.current;
      const text = contentRef.current;
      if (text === savedRef.current && !force) {
        setSave("saved");
        return true;
      }
      const job = (async () => {
        setSave("saving");
        const sent = copied.current;
        const res = await saveSceneContentAction(scene.id, text, baseRef.current, force, sent);
        if (!res.ok) {
          setSave("error");
          return false;
        }
        if (!res.data.ok) {
          setConflict({ content: res.data.content, updatedAt: res.data.updatedAt });
          setSave("conflict");
          return false;
        }
        baseRef.current = res.data.updatedAt;
        savedRef.current = text;
        copied.current -= sent;
        setConflict(null);
        if (contentRef.current === text) {
          clearDraft(scene.id);
          setSave("saved");
        } else setSave("dirty");
        return true;
      })();
      saving.current = job;
      try {
        return await job;
      } finally {
        saving.current = null;
      }
    },
    [scene.id],
  );

  /** 入力が止まったら保存する。変換前のひらがなを保存すると「書いた字数」に入ってしまうので、変換が終わるのを待つ */
  function schedule(waited = 0) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      if (composing.current && waited < COMPOSING_WAIT_MS) schedule(waited + AUTOSAVE_MS);
      else void doSave();
    }, AUTOSAVE_MS);
  }
  /** 待たずにすぐ保存する（画面を離れるときなど） */
  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    return doSave();
  }, [doSave]);

  function onChange(value: string, inputType?: string) {
    if (copyNext.current || isCopiedInput(inputType)) copied.current += writtenDiff(contentRef.current, value).added;
    copyNext.current = false;
    // 書き直すと読む位置がずれるので、読み上げは止める
    if (reader.reading) reader.stop();
    contentRef.current = value;
    setContent(value);
    writeDraft(scene.id, value);
    if (save !== "conflict") {
      setSave("dirty");
      schedule();
    }
  }

  // タブを閉じる・アプリを切り替えるときは保存し、保存前に閉じようとしたら確認する
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (contentRef.current !== savedRef.current) {
        void flush();
        e.preventDefault();
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [flush]);

  /** 保存してから移動する。保存できなければ移動しない */
  /** AI パネルを開く：いまのカーソル位置・選択範囲を覚えておく（選択があれば書き直し、なければ続き） */
  function openAi() {
    const el = area.current;
    if (!el) return;
    setProof(false);
    setAiRequest({ start: el.selectionStart, end: el.selectionEnd, value: el.value });
  }

  /** AI の案を本文に入れる。execCommand を使うので「元に戻す」で取り消せる */
  function applyAi(text: string) {
    const el = area.current;
    const req = aiRequest;
    if (!el || !req) return;
    let start = req.start;
    let end = req.end;
    // 案を作っているあいだに本文を直していたら、位置を探し直す
    if (el.value !== req.value) {
      if (end > start) {
        const i = el.value.indexOf(req.value.slice(start, end));
        if (i < 0) return void toast.error("書き直す文が見つかりません。もう一度選んでからお試しください");
        [start, end] = [i, i + (end - start)];
      } else start = end = Math.min(start, el.value.length);
    }
    // 続きの案が段落・会話で始まるときは、前の文の途中につながらないよう改行を入れる
    const head = end === start && start > 0 && el.value[start - 1] !== "\n" && /^[　「『（]/.test(text) ? "\n" : "";
    el.focus();
    el.setSelectionRange(start, end);
    if (!document.execCommand?.("insertText", false, head + text)) {
      el.setRangeText(head + text, start, end, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    setAiRequest(null);
    toast.success(end > start ? "書き直しました" : "続きを挿入しました");
  }

  /** 本文の pos 文字目にしおりを置く（作品に1つ。前のしおりは外れる） */
  async function placeMark(pos: number) {
    setPicking(false);
    const text = contentRef.current;
    const res = await setBookmarkAction(scene.id, pos, bookmarkAnchor(text, pos));
    if (!res.ok) return void toast.error(res.error);
    // サーバーは保存済みの本文で位置を探し直すので、画面ではいま書いている本文の位置を使う
    if (res.data) setMark({ ...res.data, pos, anchor: bookmarkAnchor(text, pos), excerpt: bookmarkExcerpt(bookmarkAnchor(text, pos)) });
    toast.success("しおりを置きました");
  }
  function placeMarkAtCursor() {
    if (mode === "preview") return setPicking(true);
    const el = area.current;
    if (!el) return;
    // 行の途中なら、その行の頭に置く（プレビューでも同じ段落に印が付く）
    const a = el.selectionStart;
    void placeMark(el.value.lastIndexOf("\n", a - 1) + 1);
  }
  async function removeMark() {
    const res = await clearBookmarkAction(project.id);
    if (!res.ok) return void toast.error(res.error);
    setMark(null);
    toast.success("しおりを外しました");
  }
  /** しおりの場所を出す。ほかのシーンにあれば、そのシーンを開く */
  const showMark = useCallback(() => {
    if (!mark) return;
    if (mark.sceneId !== scene.id) return void go(`/write/${mark.sceneId}?mark=1`);
    if (markPos === null) return;
    if (mode === "write") {
      const el = area.current;
      if (!el) return;
      // しおりの行を選んで見せる（そのまま推敲できるよう、書く欄にカーソルを置く）
      const end = el.value.indexOf("\n", markPos);
      selectAndReveal(el, markPos, end < 0 ? el.value.length : end);
    } else {
      document.querySelector(`[aria-label="プレビュー"] [data-line="${markLine}"]`)?.scrollIntoView({ block: "center", inline: "center" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, scene.id, markPos, markLine, mode]);
  // 目次の「しおりから推敲する」から来たら、開いたときにしおりの場所を出す
  const jumped = useRef(false);
  useEffect(() => {
    if (!jumpToMark || jumped.current || !markHere) return;
    jumped.current = true;
    requestAnimationFrame(() => showMark());
  }, [jumpToMark, markHere, showMark]);

  async function go(href: string) {
    if (await flush()) router.push(href);
    else toast.error("本文を保存できませんでした。通信状態を確かめて、もう一度お試しください");
  }

  async function changeStatus(v: string) {
    const before = status;
    setStatus(v);
    const res = await setSceneStatusAction(scene.id, v);
    if (!res.ok) {
      setStatus(before);
      return void toast.error(res.error);
    }
    // 状態の変更で更新日時が進むので、自分の変更を衝突と見なさないよう基準を合わせる
    baseRef.current = res.data.updatedAt;
  }

  const top = `/creative/projects/${project.id}`;
  // 戻り先は目次のある「本文」タブ
  const toc = `${top}/chapters`;
  const diff = chars - startChars;

  return (
    <div className="flex h-dvh flex-col bg-background">
      <style>{MANUSCRIPT_CSS}</style>
      <header className="shrink-0 border-b px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <div className="mx-auto flex max-w-3xl items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="目次へ戻る" onClick={() => go(toc)}>
            <ChevronLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground">
              {project.title} ・ {chapter.title}
            </p>
            <h1 className="truncate font-semibold">{scene.title}</h1>
          </div>
          <SaveIndicator state={save} onRetry={() => void flush()} />
          <NativeSelect aria-label="シーンの状態" value={status} onChange={(e) => void changeStatus(e.target.value)} className="h-9 w-auto shrink-0 py-0 pr-7 pl-2 text-xs">
            {SCENE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {SCENE_STATUS_LABEL[s as SceneStatus]}
              </option>
            ))}
          </NativeSelect>
          <Button variant={markOpen ? "secondary" : "ghost"} size="icon-sm" aria-label={markHere ? "しおり（このシーンにあります）" : "しおり"} aria-expanded={markOpen} onClick={() => setMarkOpen((v) => !v)}>
            <Bookmark className={markHere ? "fill-amber-400 text-amber-600" : undefined} />
          </Button>
          <Button variant={codexOpen ? "secondary" : "ghost"} size="icon-sm" aria-label="本文に出てくる人物・世界観の設定" aria-expanded={codexOpen} onClick={() => {
              // 本文の横に出すパネルは1つだけにする
              setPhrases(false);
              setCodexOpen((v) => !v);
            }}>
            <BookUser />
          </Button>
          <Button variant={history ? "secondary" : "ghost"} size="icon-sm" aria-label="本文の版（前の本文と見比べる・戻す）" aria-expanded={history} onClick={() => setHistory((v) => !v)}>
            <History />
          </Button>
          {plot ? (
            <Button variant={showPlot ? "secondary" : "ghost"} size="icon-sm" aria-label="このシーンのプロット" aria-expanded={showPlot} onClick={() => setShowPlot((v) => !v)}>
              <ClipboardList />
            </Button>
          ) : null}
          <Button variant="ghost" size="icon-sm" aria-label="シーンの設定・参考資料" onClick={() => go(`${top}/scenes/${scene.id}`)}>
            <Settings2 />
          </Button>
        </div>
        {/* スマホは指で横に送る。マウスでは送れないので、折り返して全部のボタンを見せる */}
        <div className="scrollbar-none mx-auto mt-2 flex max-w-3xl items-center gap-1.5 overflow-x-auto px-1 md:flex-wrap pointer-fine:flex-wrap">
          <div className="flex shrink-0 rounded-full border bg-card p-0.5 text-sm" role="group" aria-label="表示">
            <button type="button" aria-pressed={mode === "write"} onClick={() => setMode("write")} className={cn("flex items-center gap-1 rounded-full px-3 py-1", mode === "write" && "bg-primary text-primary-foreground")}>
              <PenLine className="size-3.5" /> 書く
            </button>
            <button
              type="button"
              aria-pressed={mode === "preview"}
              onClick={() => setMode("preview")}
              className={cn("flex items-center gap-1 rounded-full px-3 py-1", mode === "preview" && "bg-primary text-primary-foreground")}
            >
              <Eye className="size-3.5" /> プレビュー
            </button>
          </div>
          {mode === "write" ? (
            <button
              type="button"
              title="AIに続きを書いてもらう（文を選んでいれば書き直し）"
              onPointerDown={(e) => e.preventDefault()}
              onClick={openAi}
              aria-expanded={!!aiRequest}
              className={cn("flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-sm", aiRequest ? "border-primary bg-primary text-primary-foreground" : "border-primary/40 bg-primary/5 text-primary hover:bg-primary/10")}
            >
              <Sparkles className="size-3.5" /> AI
            </button>
          ) : null}
          {mode === "write" ? (
            <button
              type="button"
              title="校正：繰り返し・文末・誤り・表記（AIで誤字・文法・比喩も）"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                setAiRequest(null);
                setProof((v) => !v);
              }}
              aria-expanded={proof}
              className={cn("flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-sm", proof ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
            >
              <SpellCheck2 className="size-3.5" /> 校正
            </button>
          ) : null}
          <button
            type="button"
            title="参考フレーズ：書く参考になるフレーズを、保存した中から探す"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setCodexOpen(false);
              setPhrases((v) => !v);
            }}
            aria-expanded={phrases}
            className={cn("flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-sm", phrases ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
          >
            <Quote className="size-3.5" /> フレーズ
          </button>
          {mode === "write" ? (
            TOOLS.map((t) => (
              <button
                key={t.label}
                type="button"
                title={t.title}
                // ボタンを押してもテキスト欄の選択範囲が消えないようにする
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => area.current && t.run(area.current)}
                className="h-8 shrink-0 rounded-lg border bg-card px-2.5 text-sm hover:bg-accent"
              >
                {t.label}
              </button>
            ))
          ) : null}
          {mode === "write" ? (
            <button
              type="button"
              title="カーソルの位置から読み上げる"
              aria-pressed={reader.reading}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => (reader.reading ? reader.stop() : area.current && reader.start(content, area.current.selectionStart))}
              className={cn("flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-sm", reader.reading ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
            >
              <Volume2 className="size-3.5" /> 読み上げ
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={vertical}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setVertical(!vertical)}
            className={cn("h-8 shrink-0 rounded-lg border px-2.5 text-sm", vertical ? "border-primary bg-primary/10 text-primary" : "bg-card")}
          >
            縦書き
          </button>
        </div>
      </header>

      {markOpen ? (
        <section aria-label="しおり" className="shrink-0 border-b bg-card px-4 py-2.5">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 text-sm">
            <p className="min-w-0 flex-1">
              {mark ? (
                <>
                  🔖 {markHere ? "このシーン" : `${mark.chapterTitle} ・ ${mark.sceneTitle}`}
                  {mark.excerpt ? <span className="ml-1 text-muted-foreground">「{mark.excerpt}」</span> : null}
                </>
              ) : (
                <span className="text-muted-foreground">🔖 しおりはまだありません。読んだところに置いておくと、目次からそこへ戻れます。</span>
              )}
            </p>
            <div className="flex shrink-0 gap-1.5">
              <Button size="sm" variant={picking && mode === "preview" ? "secondary" : "default"} onPointerDown={(e) => e.preventDefault()} onClick={() => (mode === "preview" && picking ? setPicking(false) : placeMarkAtCursor())}>
                {mode === "write" ? "カーソルの行に置く" : picking ? "選ぶのをやめる" : "段落を選んで置く"}
              </Button>
              {mark ? (
                <Button size="sm" variant="outline" onClick={showMark}>
                  しおりへ移動
                </Button>
              ) : null}
              {mark ? (
                <Button size="sm" variant="ghost" onClick={() => void removeMark()}>
                  外す
                </Button>
              ) : null}
            </div>
          </div>
          {picking && mode === "preview" ? <p className="mx-auto mt-1.5 max-w-3xl text-xs text-primary">読んだところの段落を押してください。</p> : null}
        </section>
      ) : null}

      {plot && showPlot ? (
        <section aria-label="このシーンのプロット" className="max-h-[40dvh] shrink-0 overflow-y-auto border-b bg-card px-4 py-3">
          <div className="mx-auto max-w-3xl">
            <div className="flex items-center gap-2">
              <p className="flex-1 text-sm font-semibold">📋 このシーンのプロット</p>
              <button type="button" className="text-sm text-primary hover:underline" onClick={() => go(`${top}/plots?view=list&open=${scene.id}`)}>
                プロットを編集
              </button>
            </div>
            <PlanSummary summary={plot.summary} plan={plot.plan} characters={plot.characters} />
          </div>
        </section>
      ) : null}

      {draft ? (
        <div className="shrink-0 border-b bg-amber-50 px-4 py-2 text-sm dark:bg-amber-950/40" role="status">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
            <span className="flex-1">この端末に、保存されていない下書き（{new Date(draft.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}）があります。</span>
            <Button
              size="sm"
              onClick={() => {
                onChange(draft.content);
                setDraft(null);
              }}
            >
              復元する
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                clearDraft(scene.id);
                setDraft(null);
              }}
            >
              破棄
            </Button>
          </div>
        </div>
      ) : null}

      {conflict ? (
        <div className="shrink-0 border-b bg-destructive/10 px-4 py-2 text-sm" role="alert">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
            <span className="flex-1">別の画面・端末でこのシーンの本文が更新されています。どちらを残しますか？</span>
            <Button size="sm" onClick={() => void doSave(true)}>
              この画面の内容で上書き
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                contentRef.current = conflict.content;
                savedRef.current = conflict.content;
                copied.current = 0;
                baseRef.current = conflict.updatedAt;
                setContent(conflict.content);
                clearDraft(scene.id);
                setConflict(null);
                setSave("saved");
              }}
            >
              あちらの内容を読み込む
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="min-h-0 min-w-0 flex-1 overflow-auto">
        {mode === "write" ? (
          <textarea
            ref={area}
            value={content}
            onChange={(e) => onChange(e.target.value, (e.nativeEvent as InputEvent).inputType)}
            onPaste={() => {
              copyNext.current = true;
              // 画像など、文字にならない貼り付けでは入力が起きないので、印を残さない
              setTimeout(() => (copyNext.current = false), 0);
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onBlur={() => void flush()}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "s") {
                e.preventDefault();
                void flush();
              }
            }}
            aria-label="本文"
            placeholder={"　ここに本文を書きます。\n　ルビは |漢字《かんじ》、傍点は 《《強調》》。入力は自動で保存されます。"}
            spellCheck={false}
            autoCapitalize="off"
            // 画面が広ければ（縦書きなら高ければ）、選んだ形の字数で折り返す（0.99em はスクロールバーの分。1字には足りない）
            style={vertical ? { writingMode: "vertical-rl", maxHeight: `calc(${cols + 0.99}em + 3rem)` } : { maxWidth: `calc(${cols + 0.99}em + 2.5rem)` }}
            className="mx-auto block h-full min-h-[50dvh] w-full resize-none bg-transparent px-5 py-6 font-serif text-[17px] leading-[2] outline-none placeholder:text-muted-foreground/60"
          />
        ) : (
          <div className="mx-auto max-w-3xl p-4">
            <article className={cn("ms-paper rounded-lg border px-6 py-8 shadow-sm", vertical && "ms-vertical", picking && "ms-picking")} aria-label="プレビュー">
              <h3>{scene.title}</h3>
              {content.trim() ? (
                <ManuscriptBody content={content} markLine={markLine} onPick={picking ? (i) => void placeMark(lineStarts(content)[i] ?? 0) : undefined} />
              ) : (
                <p style={{ color: "#888" }}>まだ本文がありません。</p>
              )}
            </article>
          </div>
        )}
      </main>
        {/* 参考フレーズ：広い画面では本文の横、狭い画面では下に出す */}
        {phrases ? (
          <PhrasePanel
            sceneId={scene.id}
            ai={ai}
            getPassage={() => {
              const text = contentRef.current;
              const at = area.current?.selectionStart ?? text.length;
              return { before: text.slice(Math.max(0, at - 1500), at), after: text.slice(at, at + 500) };
            }}
            getContent={() => contentRef.current}
            onSelect={(start, end) => {
              setMode("write");
              requestAnimationFrame(() => area.current && selectAndReveal(area.current, start, end));
            }}
            onOpen={(href) => void go(href)}
            onClose={() => setPhrases(false)}
            className="max-h-[50dvh] shrink-0 border-t lg:max-h-none lg:w-96 lg:border-t-0 lg:border-l"
          />
        ) : null}
        {/* 設定：広い画面では本文の横に出す */}
        {codexOpen ? <CodexPanel codex={codex} content={content} projectId={project.id} onClose={() => setCodexOpen(false)} onOpen={(href) => void go(href)} className="hidden w-80 shrink-0 border-l lg:block" /> : null}
      </div>
      {codexOpen ? <CodexPanel codex={codex} content={content} projectId={project.id} onClose={() => setCodexOpen(false)} onOpen={(href) => void go(href)} className="max-h-[45dvh] shrink-0 border-t lg:hidden" /> : null}

      {history ? (
        <SnapshotPanel
          sceneId={scene.id}
          content={content}
          flush={flush}
          onRestore={(text) => {
            setMode("write");
            // 書く画面に戻してから入れ替える（元に戻す〔Ctrl+Z〕で取り消せるように、テキスト欄への入力として入れる）
            requestAnimationFrame(() => {
              const el = area.current;
              copyNext.current = true;
              if (el) replaceRange(el, 0, el.value.length, text);
              else onChange(text);
            });
          }}
          onClose={() => setHistory(false)}
        />
      ) : null}
      {reader.reading ? <ReadAloudBar reader={reader} /> : null}
      {proof && mode === "write" ? (
        <ProofreadPanel
          sceneId={scene.id}
          ai={ai}
          content={content}
          names={names}
          terms={terms}
          getSelection={() => ({ start: area.current?.selectionStart ?? 0, end: area.current?.selectionEnd ?? 0 })}
          onSelect={(start, end) => area.current && selectAndReveal(area.current, start, end)}
          onReplace={(start, end, text) => area.current && replaceRange(area.current, start, end, text)}
          onClose={() => setProof(false)}
        />
      ) : null}
      {aiRequest && mode === "write" ? <AiAssist key={`${aiRequest.start}-${aiRequest.end}-${aiRequest.value.length}`} sceneId={scene.id} ai={ai} request={aiRequest} onApply={applyAi} onClose={() => setAiRequest(null)} /> : null}

      <footer className="shrink-0 border-t px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-1 flex max-w-3xl flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <PageFormatSelect initial={pageFormat} onChange={setFormat} />
          <p aria-label="ページ数">
            このシーン <span className="font-semibold text-foreground">{formatPages(lines, format)}</span>{" "}
            <span className="ml-1">
              全体 <span className="font-semibold text-foreground">{formatPages(lines + otherLines[format], format)}</span>
            </span>
          </p>
        </div>
        <div className="mx-auto flex max-w-3xl items-center gap-1 text-sm">
          <Button variant="ghost" size="sm" disabled={!prev} onClick={() => prev && go(`/write/${prev.id}`)} aria-label={prev ? `前のシーン：${prev.title}` : "前のシーンはありません"} className="min-w-0 max-w-[38%]">
            <ChevronLeft /> <span className="truncate">{prev ? prev.title : "前へ"}</span>
          </Button>
          <p className="flex-1 text-center text-xs text-muted-foreground tabular-nums" aria-label="文字数">
            {chars.toLocaleString()}字{diff ? <span className={cn("ml-1", diff > 0 ? "text-primary" : "")}>（{diff > 0 ? "+" : ""}{diff.toLocaleString()}）</span> : null}
          </p>
          <Button variant="ghost" size="sm" disabled={!next} onClick={() => next && go(`/write/${next.id}`)} aria-label={next ? `次のシーン：${next.title}` : "次のシーンはありません"} className="min-w-0 max-w-[38%]">
            <span className="truncate">{next ? next.title : "次へ"}</span> <ChevronRight />
          </Button>
        </div>
      </footer>
      {/* 目次への戻り先（JavaScript が使えないとき用） */}
      <Link href={toc} className="sr-only">
        目次へ
      </Link>
    </div>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error")
    return (
      <button type="button" onClick={onRetry} className="flex shrink-0 items-center gap-1 rounded-full bg-destructive/10 px-2 py-1 text-xs text-destructive" role="status">
        <CloudOff className="size-3.5" /> 保存できません・再試行
      </button>
    );
  const view = {
    saved: { icon: <Check className="size-3.5" />, text: "保存済み", cls: "text-muted-foreground" },
    dirty: { icon: <PenLine className="size-3.5" />, text: "編集中", cls: "text-muted-foreground" },
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "保存中", cls: "text-muted-foreground" },
    conflict: { icon: <AlertTriangle className="size-3.5" />, text: "確認が必要", cls: "text-destructive" },
  }[state];
  return (
    <span className={cn("flex shrink-0 items-center gap-1 px-1 text-xs", view.cls)} role="status" aria-label={`本文：${view.text}`}>
      {view.icon}
      <span className="hidden sm:inline">{view.text}</span>
    </span>
  );
}
