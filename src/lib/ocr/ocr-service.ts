"use client";

/**
 * OCRService
 * OCR エンジンを抽象化し、設定に応じて切り替える。
 *  - tesseract     : 端末内（ブラウザ）で処理。画像は外部に送信されない（既定）
 *  - server        : /api/ocr 経由でサーバー側エンジン（Google Cloud Vision 等）を利用
 * 新しいエンジンは OcrEngine を実装して ENGINES に追加する。
 */
import { cleanOcrText } from "./text";
import { downscaleImage } from "@/lib/client/image";

export type OcrDirection = "horizontal" | "vertical";

export interface OcrOptions {
  direction: OcrDirection;
  /** 英数字を多く含む場合 true（英語モデルを併用） */
  withEnglish?: boolean;
  onProgress?: (p: { status: string; progress: number }) => void;
}

export interface OcrResult {
  text: string;
  confidence: number | null;
  engine: string;
}

export interface OcrEngine {
  name: string;
  recognize(image: Blob, opts: OcrOptions): Promise<{ text: string; confidence: number | null }>;
}

const STATUS_JA: Record<string, string> = {
  "loading tesseract core": "OCRエンジンを準備しています",
  "initializing tesseract": "OCRエンジンを初期化しています",
  "loading language traineddata": "日本語データを読み込んでいます（初回のみ時間がかかります）",
  "initializing api": "準備しています",
  "recognizing text": "文字を認識しています",
};

/* ---------- Tesseract.js（端末内処理） ---------- */
type TWorker = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;
const workers = new Map<string, Promise<TWorker>>();
let progressHandler: OcrOptions["onProgress"];

async function getWorker(langs: string[]): Promise<TWorker> {
  const key = langs.join("+");
  if (!workers.has(key)) {
    workers.set(
      key,
      (async () => {
        const { createWorker } = await import("tesseract.js");
        return createWorker(langs, 1, {
          logger: (m) => progressHandler?.({ status: STATUS_JA[m.status] ?? m.status, progress: m.progress }),
        });
      })().catch((e) => {
        workers.delete(key);
        throw e;
      }),
    );
  }
  return workers.get(key)!;
}

function tesseractLangs(opts: Pick<OcrOptions, "direction" | "withEnglish">) {
  const base = opts.direction === "vertical" ? "jpn_vert" : "jpn";
  return opts.withEnglish ? [base, "eng"] : [base];
}

export const tesseractEngine: OcrEngine = {
  name: "tesseract",
  async recognize(image, opts) {
    progressHandler = opts.onProgress;
    const worker = await getWorker(tesseractLangs(opts));
    await worker.setParameters({
      // 縦書き：縦に並んだ一様なテキストブロック(5) / 横書き：一様なテキストブロック(6)
      tessedit_pageseg_mode: (opts.direction === "vertical" ? "5" : "6") as never,
      preserve_interword_spaces: "1",
    });
    const { data } = await worker.recognize(image);
    return { text: data.text, confidence: typeof data.confidence === "number" ? data.confidence : null };
  },
};

/* ---------- サーバー側エンジン ---------- */
/** サーバーOCRが失敗したあと、この時間は試さずに端末内で読む（毎回、送信と失敗を待たないため） */
const SERVER_RETRY_MS = 60 * 60 * 1000;
const SERVER_FAILED_KEY = "booknest.ocrServerFailedAt";

function serverFailedRecently(): boolean {
  try {
    const age = Date.now() - Number(localStorage.getItem(SERVER_FAILED_KEY) ?? 0);
    return age >= 0 && age < SERVER_RETRY_MS;
  } catch {
    return false;
  }
}

function markServerFailed() {
  try {
    localStorage.setItem(SERVER_FAILED_KEY, String(Date.now()));
  } catch {
    /* storage 無効時は毎回試す */
  }
}

/** 設定でエンジンを選び直したときは、すぐにサーバーOCRを試せるようにする */
export function forgetServerFailure() {
  try {
    localStorage.removeItem(SERVER_FAILED_KEY);
  } catch {
    /* noop */
  }
}

export const serverEngine: OcrEngine = {
  name: "server",
  async recognize(image, opts) {
    opts.onProgress?.({ status: "サーバーで文字を認識しています", progress: 0.3 });
    // サーバーへの送信サイズを抑える（送信時間の短縮と、クラウドのリクエスト上限対策）
    const upload = image.size > 500_000 ? await downscaleImage(image, 2400, 0.85) : image;
    const fd = new FormData();
    fd.append("file", new File([upload], "ocr.jpg", { type: upload.type || "image/jpeg" }));
    fd.append("direction", opts.direction);
    const res = await fetch("/api/ocr", { method: "POST", body: fd });
    const json = (await res.json().catch(() => null)) as { ok: boolean; text?: string; confidence?: number; error?: string } | null;
    if (!json?.ok) {
      markServerFailed();
      throw new Error(json?.error ?? "OCRに失敗しました");
    }
    opts.onProgress?.({ status: "完了", progress: 1 });
    return { text: json.text ?? "", confidence: json.confidence ?? null };
  },
};

const ENGINES: Record<string, OcrEngine> = { tesseract: tesseractEngine, server: serverEngine };

export async function getOcrEngineName(): Promise<string> {
  let local: string | null = null;
  try {
    local = localStorage.getItem("booknest.ocrEngine");
  } catch {
    /* storage 無効時は既定 */
  }
  if (local === "tesseract" || serverFailedRecently()) return "tesseract";
  try {
    const res = await fetch("/api/ocr");
    const json = (await res.json()) as { serverAvailable: boolean; defaultEngine: string };
    // 端末に「サーバーOCR」の選択が残っていても、サーバー側が未設定なら端末内で処理する
    return json.serverAvailable && (local === "server" || json.defaultEngine === "server") ? "server" : "tesseract";
  } catch {
    return "tesseract";
  }
}

/** 範囲を選んでいる間に、端末内OCRの準備（エンジンと日本語データの読み込み）を済ませておく */
export async function prepareOcr(opts: Pick<OcrOptions, "direction" | "withEnglish">): Promise<void> {
  if ((await getOcrEngineName()) !== "tesseract") return;
  // 失敗しても、読み取るときにもう一度読み込む
  await getWorker(tesseractLangs(opts)).catch(() => undefined);
}

export async function recognizeText(image: Blob, opts: OcrOptions & { joinLines?: boolean; engine?: string }): Promise<OcrResult> {
  const name = opts.engine ?? (await getOcrEngineName());
  let engine = ENGINES[name] ?? tesseractEngine;
  try {
    const r = await engine.recognize(image, opts).catch((e) => {
      if (engine === tesseractEngine) throw e;
      // サーバーOCRが失敗したら（キーの期限切れ・通信エラーなど）、端末内で読み直す
      console.warn("[OCR] server failed, falling back to tesseract", e);
      engine = tesseractEngine;
      return engine.recognize(image, opts);
    });
    return { text: cleanOcrText(r.text, { joinLines: opts.joinLines }), confidence: r.confidence, engine: engine.name };
  } catch (e) {
    console.error("[OCR]", e);
    if (!navigator.onLine) throw new Error("オフラインのため OCR エンジンを読み込めませんでした。初回はネットワーク接続が必要です。");
    throw new Error("文字を読み取れませんでした。範囲を調整するか、再度お試しください。");
  }
}
