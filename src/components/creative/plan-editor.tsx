"use client";

/**
 * 章・シーンのプロット：何を（出来事）・誰が・いつ・どこで・なぜ・どのように ＋ 人物の感情の流れ。
 * 入力すると少し待って自動で保存する（保存ボタンはない）。
 * 感情は人物ごとに「段階」を並べる。1つの段階に感情をいくつでも選べ、段階（変化）もいくつでも足せる。
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, Check, ChevronDown, ChevronUp, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { EMOTION_GROUPS, whenSuggestions, type CharacterEmotion, type EmotionBeat, type Plan } from "@/lib/plan";
import { savePlanAction } from "@/server/actions/creative";
import type { PlanContext } from "@/server/services/plan";

type Status = "saved" | "dirty" | "saving" | "error";
const SAVE_DELAY = 800;
const noopSubscribe = () => () => {};
const emptyBeat = (): EmotionBeat => ({ emotions: [], note: "" });
const keyOf = (e: { characterId?: string | null; name: string }) => e.characterId || `name:${e.name}`;

export function PlanEditor({
  target,
  initialSummary,
  initialPlan,
  context,
  onChange,
  embedded,
}: {
  target: { kind: "chapter" | "scene"; id: string };
  initialSummary: string;
  initialPlan: Plan;
  context: PlanContext;
  /** 入力のたびに呼ぶ（プロットタブで、閉じたときの表示を最新にする） */
  onChange?: (v: { summary: string; plan: Plan }) => void;
  /** プロットタブのカードの中に置く（枠と見出しを省く）。title は章・シーンの名前 */
  embedded?: { title: string };
}) {
  const { kind, id } = target;
  const unit = kind === "chapter" ? "章" : "シーン";
  const [summary, setSummary] = useState(initialSummary);
  const [plan, setPlan] = useState<Plan>(initialPlan);
  const [status, setStatus] = useState<Status>("saved");
  const latest = useRef({ summary: initialSummary, plan: initialPlan });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const savedAny = useRef(false);
  const router = useRouter();

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const snapshot = latest.current;
    // 保存は順番に行う（古い内容があとから届いて上書きしないように）
    chain.current = chain.current.then(async () => {
      setStatus("saving");
      const res = await savePlanAction({ kind, id }, { summary: snapshot.summary, plan: snapshot.plan }).catch(() => null);
      if (!res?.ok) {
        setStatus("error");
        toast.error(res && !res.ok ? res.error : "保存できませんでした。通信状況を確認してください。");
        return;
      }
      savedAny.current = true;
      setStatus(latest.current === snapshot ? "saved" : "dirty");
    });
  }, [kind, id]);

  const schedule = useCallback(
    (next: { summary: string; plan: Plan }) => {
      latest.current = next;
      onChange?.(next);
      setStatus("dirty");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY);
    },
    [flush, onChange],
  );

  // 画面を離れるときは、待っている分をすぐ保存する
  useEffect(() => {
    const onHide = () => timer.current && flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      if (timer.current) flush();
      // 目次・章の一覧など、ほかの画面に保存した内容を出す（覚えている古い画面を捨てる）
      if (savedAny.current) void chain.current.then(() => router.refresh());
    };
  }, [flush, router]);

  // 続けて操作しても前の変更を失わないよう、いつも最新の内容（latest）から作る
  function updatePlan(fn: (p: Plan) => Plan) {
    const next = fn(latest.current.plan);
    setPlan(next);
    schedule({ summary: latest.current.summary, plan: next });
  }
  function updateSummary(v: string) {
    setSummary(v);
    schedule({ summary: v, plan: latest.current.plan });
  }
  const set = <K extends "when" | "where" | "why" | "how">(k: K, v: string) => updatePlan((p) => ({ ...p, [k]: v }));

  /* ---------- 誰が ---------- */
  function toggleWho(cid: string) {
    updatePlan((p) => {
      const on = p.who.characterIds.includes(cid);
      const characterIds = on ? p.who.characterIds.filter((x) => x !== cid) : [...p.who.characterIds, cid];
      let emotions = p.emotions;
      if (!on && !emotions.some((e) => e.characterId === cid)) {
        // 前のシーン（章）の終わりの感情を、最初の段階に引き継ぐ
        const prev = context.previousEmotions[cid];
        emotions = [...emotions, { characterId: cid, name: "", beats: [{ emotions: prev ?? [], note: "" }] }];
      }
      if (on) {
        // 何も書いていなければ感情の欄も外す（書いてあれば残す）
        const inherited = (context.previousEmotions[cid] ?? []).join("・");
        emotions = emotions.filter((e) => e.characterId !== cid || e.beats.length > 1 || e.beats.some((b) => b.note || (b.emotions.length && b.emotions.join("・") !== inherited)));
      }
      return { ...p, who: { ...p.who, characterIds }, emotions };
    });
  }

  /* ---------- 感情 ---------- */
  const people: CharacterEmotion[] = [
    ...plan.who.characterIds.map((id) => plan.emotions.find((e) => e.characterId === id) ?? { characterId: id, name: "", beats: [emptyBeat()] }),
    ...plan.emotions.filter((e) => !e.characterId || !plan.who.characterIds.includes(e.characterId)),
  ];
  function updatePerson(person: CharacterEmotion, fn: (e: CharacterEmotion) => CharacterEmotion | null) {
    updatePlan((p) => {
      const k = keyOf(person);
      const exists = p.emotions.some((e) => keyOf(e) === k);
      const list = exists ? p.emotions : [...p.emotions, person];
      return { ...p, emotions: list.map((e) => (keyOf(e) === k ? fn(e) : e)).filter((e): e is CharacterEmotion => !!e) };
    });
  }
  const nameOf = (e: CharacterEmotion) => context.characters.find((c) => c.id === e.characterId)?.name ?? e.name;
  const [otherName, setOtherName] = useState("");
  // 画面の準備ができたか（それまでの入力は保存されないため、テストはこれを待つ）
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);

  return (
    <section aria-label={embedded ? `「${embedded.title}」のプロット` : "プロット"} data-ready={ready || undefined} className={embedded ? "space-y-5" : "space-y-5 rounded-2xl border bg-card p-4"}>
      <div className="flex items-center gap-2">
        {embedded ? <span className="flex-1" /> : <h3 className="flex-1 font-semibold">📋 プロット（5W1H・感情）</h3>}
        <SaveStatus status={status} />
      </div>

      <Labeled id={`${target.id}-what`} label="何を（出来事）" hint={`この${unit}で起きること。目次・AIの執筆の手伝いにも使われます`}>
        <Textarea id={`${target.id}-what`} value={summary} onChange={(e) => updateSummary(e.target.value)} rows={3} maxLength={10000} placeholder="例：嵐の夜、ハルは灯台の灯りを守るため、ひとりで塔に登る" />
      </Labeled>

      <div className="space-y-2">
        <p className="text-sm font-medium">誰が</p>
        {context.characters.length ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="誰が">
            {context.characters.map((c) => {
              const on = plan.who.characterIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleWho(c.id)}
                  className={cn("h-9 rounded-full border px-3 text-sm", on ? "border-primary bg-primary/10 font-semibold text-primary" : "bg-background text-muted-foreground hover:bg-accent")}
                >
                  {on ? <Check className="mr-1 inline size-3.5" /> : null}
                  {c.name}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            <Link href={`/creative/projects/${context.projectId}/characters`} className="text-primary underline">
              人物
            </Link>
            を登録すると、ここでタップして選べます。
          </p>
        )}
        <Input value={plan.who.others} onChange={(e) => updatePlan((p) => ({ ...p, who: { ...p.who, others: e.target.value } }))} aria-label="そのほかの人物" placeholder="そのほかの人物（例：港の漁師たち）" maxLength={300} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled id={`${target.id}-when`} label="いつ">
          <Input id={`${target.id}-when`} value={plan.when} onChange={(e) => set("when", e.target.value)} maxLength={500} placeholder="例：嵐の夜、第1章の3日後" />
          <Chips items={whenSuggestions(unit)} onPick={(x) => set("when", plan.when ? `${plan.when}、${x}` : x)} label="いつの候補" />
        </Labeled>
        <Labeled id={`${target.id}-where`} label="どこで">
          <Input id={`${target.id}-where`} value={plan.where} onChange={(e) => set("where", e.target.value)} maxLength={500} list={`${target.id}-places`} placeholder="例：岬の灯台の最上階" />
          <datalist id={`${target.id}-places`}>
            {context.places.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          {context.places.length ? <Chips items={context.places.slice(0, 8)} onPick={(x) => set("where", x)} label="どこでの候補" /> : null}
        </Labeled>
      </div>

      <Labeled id={`${target.id}-why`} label="なぜ（目的・動機）">
        <Textarea id={`${target.id}-why`} value={plan.why} onChange={(e) => set("why", e.target.value)} rows={2} maxLength={2000} placeholder="例：父との約束を守るため／灯りが消えると船が座礁するから" />
      </Labeled>
      <Labeled id={`${target.id}-how`} label="どのように（手段・展開）">
        <Textarea id={`${target.id}-how`} value={plan.how} onChange={(e) => set("how", e.target.value)} rows={2} maxLength={2000} placeholder="例：停電した塔を手回しの発電機で動かす。途中でミオが駆けつける" />
      </Labeled>

      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium">人物の感情</p>
          <p className="text-xs text-muted-foreground">
            「誰が」で選んだ人物ごとに、感情の流れを段階で書きます。1つの段階に感情をいくつでも選べ、「変化を追加」で段階を増やせます。
            {context.previousTitle ? `最初の段階には、前の${unit}「${context.previousTitle}」の終わりの感情が入ります。` : ""}
          </p>
        </div>
        {people.map((person) => (
          <PersonEmotions key={keyOf(person)} name={nameOf(person) || "（名前なし）"} person={person} onChange={(fn) => updatePerson(person, fn)} />
        ))}
        <div className="flex gap-2">
          <Input value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="登録していない人物の名前" aria-label="感情を書く人物を追加" maxLength={60} />
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            disabled={!otherName.trim() || people.some((p) => !p.characterId && p.name === otherName.trim())}
            onClick={() => {
              const name = otherName.trim();
              updatePlan((p) => ({ ...p, emotions: [...p.emotions, { characterId: null, name, beats: [{ emotions: context.previousEmotions[`name:${name}`] ?? [], note: "" }] }] }));
              setOtherName("");
            }}
          >
            <Plus /> 追加
          </Button>
        </div>
      </div>
    </section>
  );
}

function PersonEmotions({ name, person, onChange }: { name: string; person: CharacterEmotion; onChange: (fn: (e: CharacterEmotion) => CharacterEmotion | null) => void }) {
  const beats = person.beats.length ? person.beats : [emptyBeat()];
  const cur = (e: CharacterEmotion) => (e.beats.length ? e.beats : [emptyBeat()]);
  const setBeat = (i: number, fn: (b: EmotionBeat) => EmotionBeat) => onChange((e) => ({ ...e, beats: cur(e).map((b, j) => (j === i ? fn(b) : b)) }));
  return (
    <div className="rounded-xl border bg-background p-3" role="group" aria-label={`${name}の感情`}>
      <div className="mb-2 flex items-center gap-2">
        <p className="flex-1 font-medium">{name}</p>
        {!person.characterId ? (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`${name}の感情を削除`} onClick={() => onChange(() => null)}>
            <X className="size-4" />
          </Button>
        ) : null}
      </div>
      <ol className="space-y-1">
        {beats.map((b, i) => (
          <li key={i}>
            {i > 0 ? <ArrowDown className="mx-auto my-0.5 size-4 text-muted-foreground" aria-hidden /> : null}
            <Beat
              label={`${name}の段階${i + 1}`}
              index={i}
              beat={b}
              onChange={(fn) => setBeat(i, fn)}
              onRemove={beats.length > 1 ? () => onChange((e) => ({ ...e, beats: cur(e).filter((_, j) => j !== i) })) : undefined}
            />
          </li>
        ))}
      </ol>
      <Button type="button" variant="ghost" size="sm" className="mt-1 w-full" onClick={() => onChange((e) => ({ ...e, beats: [...cur(e), emptyBeat()] }))}>
        <Plus /> 変化を追加
      </Button>
    </div>
  );
}

function Beat({ label, index, beat, onChange, onRemove }: { label: string; index: number; beat: EmotionBeat; onChange: (fn: (b: EmotionBeat) => EmotionBeat) => void; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const toggle = (x: string) => onChange((b) => ({ ...b, emotions: b.emotions.includes(x) ? b.emotions.filter((y) => y !== x) : [...b.emotions, x] }));
  const addCustom = () => {
    const x = custom.trim().slice(0, 20);
    if (x && !beat.emotions.includes(x)) onChange((b) => ({ ...b, emotions: [...b.emotions, x] }));
    setCustom("");
  };
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-2" role="group" aria-label={label}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{index + 1}</span>
        {beat.emotions.map((x) => (
          <span key={x} className="inline-flex h-8 items-center gap-0.5 rounded-full bg-primary/10 pr-1 pl-3 text-sm font-medium text-primary">
            {x}
            <button type="button" aria-label={`${label}から「${x}」を外す`} onClick={() => toggle(x)} className="rounded-full p-1 hover:bg-primary/20">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <Button type="button" variant="outline" size="sm" className="h-8" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label={`${label}の感情を選ぶ`}>
          {open ? <ChevronUp /> : <ChevronDown />} 感情
        </Button>
        {onRemove ? (
          <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label={`${label}を削除`} onClick={onRemove}>
            <X className="size-4" />
          </Button>
        ) : null}
      </div>
      {open ? (
        <div className="space-y-2 rounded-lg border bg-card p-2">
          {EMOTION_GROUPS.map((g) => (
            <div key={g.label} className="flex flex-wrap items-center gap-1">
              <span className="w-14 shrink-0 text-xs text-muted-foreground">{g.label}</span>
              {g.emotions.map((x) => {
                const on = beat.emotions.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(x)}
                    className={cn("h-8 rounded-full border px-2.5 text-xs", on ? "border-primary bg-primary/10 font-semibold text-primary" : "bg-background hover:bg-accent")}
                  >
                    {x}
                  </button>
                );
              })}
            </div>
          ))}
          <div className="flex gap-2">
            <Input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addCustom();
                }
              }}
              placeholder="ほかの感情を入力"
              aria-label={`${label}にほかの感情を追加`}
              maxLength={20}
              className="h-9"
            />
            <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" disabled={!custom.trim()} onClick={addCustom}>
              追加
            </Button>
          </div>
        </div>
      ) : null}
      <Input value={beat.note} onChange={(e) => onChange((b) => ({ ...b, note: e.target.value }))} placeholder={index === 0 ? "そのときの様子（例：嵐の音に眠れない）" : "変化のきっかけ（例：灯りが消えたのを見て）"} aria-label={`${label}のきっかけ・様子`} maxLength={300} className="h-9" />
    </div>
  );
}

function Labeled({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Chips({ items, onPick, label }: { items: string[]; onPick: (x: string) => void; label: string }) {
  return (
    <div className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 pt-0.5" role="group" aria-label={label}>
      {items.map((x) => (
        <button key={x} type="button" onClick={() => onPick(x)} className="h-7 shrink-0 rounded-full border bg-background px-2.5 text-xs text-muted-foreground hover:bg-accent">
          {x}
        </button>
      ))}
    </div>
  );
}

function SaveStatus({ status }: { status: Status }) {
  const text = status === "saving" ? "保存中…" : status === "dirty" ? "入力中" : status === "error" ? "保存できませんでした" : "保存済み";
  return (
    <span role="status" aria-label={`プロット：${text}`} className={cn("flex items-center gap-1 text-xs", status === "error" ? "text-destructive" : "text-muted-foreground")}>
      {status === "saving" ? <Loader2 className="size-3 animate-spin" /> : status === "saved" ? <Check className="size-3" /> : null}
      {text}
    </span>
  );
}
