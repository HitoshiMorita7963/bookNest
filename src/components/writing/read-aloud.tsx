"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { speechChunks, type SpeechChunk } from "@/lib/read-aloud";

const RATE_KEY = "booknest:read-rate";
export const READ_RATES = [0.8, 1, 1.3, 1.6, 2] as const;

function savedRate(): number {
  try {
    const v = Number(localStorage.getItem(RATE_KEY));
    return READ_RATES.includes(v as (typeof READ_RATES)[number]) ? v : 1;
  } catch {
    return 1;
  }
}

interface ReaderState {
  reading: boolean;
  current: SpeechChunk | null;
  rate: number;
}
interface ReaderHandlers {
  onSentence: (c: SpeechChunk) => void;
  onStop: (pos: number) => void;
}

/** 読み上げの進み具合を持つ（React の外）。1文ずつ読み、変わったら update に知らせる */
class Reader {
  private run = 0;
  private chunks: SpeechChunk[] = [];
  private index = 0;
  private handlers: ReaderHandlers = { onSentence: () => {}, onStop: () => {} };
  setHandlers(h: ReaderHandlers) {
    this.handlers = h;
  }
  state: ReaderState = { reading: false, current: null, rate: 1 };
  constructor(private update: (s: ReaderState) => void) {}

  private set(patch: Partial<ReaderState>) {
    this.state = { ...this.state, ...patch };
    this.update(this.state);
  }
  private finish(id: number) {
    if (this.run !== id) return;
    this.run++;
    this.set({ reading: false, current: null });
  }
  private speakFrom(i: number, id: number) {
    const c = this.chunks[i];
    if (!c || this.run !== id) return this.finish(id);
    this.index = i;
    const u = new SpeechSynthesisUtterance(c.speech);
    u.lang = "ja-JP";
    u.rate = this.state.rate;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith("ja"));
    if (voice) u.voice = voice;
    u.onstart = () => {
      if (this.run !== id) return;
      this.set({ current: c });
      this.handlers.onSentence(c);
    };
    u.onend = () => this.speakFrom(i + 1, id);
    u.onerror = (e) => {
      if (e.error === "interrupted" || e.error === "canceled" || this.run !== id) return;
      this.finish(id);
      toast.error("読み上げできませんでした");
    };
    speechSynthesis.speak(u);
  }

  start(text: string, from: number) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return void toast.error("このブラウザは読み上げに対応していません");
    // 最後まで読んだあとにカーソルが末尾にあるときは、頭から読む
    let list = speechChunks(text, from);
    if (!list.length) list = speechChunks(text, 0);
    if (!list.length) return void toast.error("読み上げる本文がありません");
    speechSynthesis.cancel();
    this.chunks = list;
    const id = ++this.run;
    this.set({ reading: true });
    this.speakFrom(0, id);
  }
  stop() {
    if (!this.state.reading) return;
    this.run++;
    speechSynthesis.cancel();
    const c = this.chunks[this.index];
    this.set({ reading: false, current: null });
    if (c) this.handlers.onStop(c.start);
  }
  /** 速さを変えたら、今の文から読み直す */
  setRate(rate: number) {
    this.set({ rate });
    try {
      localStorage.setItem(RATE_KEY, String(rate));
    } catch {}
    if (!this.state.reading) return;
    const id = ++this.run;
    speechSynthesis.cancel();
    this.speakFrom(this.index, id);
  }
  dispose() {
    this.run++;
    if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
  }
}

/**
 * ブラウザの音声で本文を読み上げる（本文はどこにも送らない）。
 * 1文ずつ読み、読み始めに onSentence を呼ぶ。止めたら onStop に、読んでいた文の頭の位置を渡す。
 */
export function useReadAloud(handlers: ReaderHandlers) {
  const [state, setState] = useState<ReaderState>(() => ({ reading: false, current: null, rate: savedRate() }));
  const [reader] = useState(() => {
    const r = new Reader(setState);
    r.state = { ...r.state, rate: savedRate() };
    return r;
  });
  useEffect(() => {
    reader.setHandlers(handlers);
  });
  // 画面を離れたら止める
  useEffect(() => () => reader.dispose(), [reader]);
  return {
    ...state,
    start: useCallback((text: string, from: number) => reader.start(text, from), [reader]),
    stop: useCallback(() => reader.stop(), [reader]),
    setRate: useCallback((r: number) => reader.setRate(r), [reader]),
  };
}

export function ReadAloudBar({ reader }: { reader: ReturnType<typeof useReadAloud> }) {
  return (
    <section className="shrink-0 border-t bg-card px-4 py-2" aria-label="読み上げ">
      <div className="mx-auto flex max-w-3xl items-center gap-2 text-sm">
        <Volume2 className="size-4 shrink-0 text-primary" aria-hidden />
        <p className="min-w-0 flex-1 truncate font-serif" aria-live="polite">
          {reader.current?.speech ?? "読み上げています…"}
        </p>
        <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          速さ
          <select aria-label="読み上げの速さ" value={reader.rate} onChange={(e) => reader.setRate(Number(e.target.value))} className="h-8 rounded-md border bg-background px-1 text-xs">
            {READ_RATES.map((r) => (
              <option key={r} value={r}>
                {r}倍
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="outline" onPointerDown={(e) => e.preventDefault()} onClick={reader.stop}>
          <Square /> 止める
        </Button>
      </div>
    </section>
  );
}
