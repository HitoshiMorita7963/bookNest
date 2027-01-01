"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/form-controls";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import { DEFAULT_GENRES, GOAL_LABEL, GOAL_TYPES, goalUnit, PAGES_PER_BOOK, type GoalType } from "@/lib/constants";
import { createGoalAction, deleteGoalAction, updateGoalTargetAction } from "@/server/actions/goals";

export function NewGoalButton({ defaultYear, yearlyBooks }: { defaultYear: number; /** その年の年間冊数の目標 */ yearlyBooks: number | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<GoalType>("YEARLY_BOOKS");
  const [year, setYear] = useState(String(defaultYear));
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const [genre, setGenre] = useState("");
  const [target, setTarget] = useState("");
  const [books, setBooks] = useState("");
  const [pending, start] = useTransition();

  /** 冊数を入れたら、1冊350ページとして目標ページ数を出す */
  function changeBooks(v: string) {
    setBooks(v);
    const n = Number(v.normalize("NFKC"));
    setTarget(Number.isInteger(n) && n > 0 ? String(n * PAGES_PER_BOOK) : "");
  }
  function changeType(t: GoalType) {
    setType(t);
    // 単位が変わるので、入れた値は引き継がない。ページ数は年間冊数の目標から計算しておく
    if (t === "YEARLY_PAGES" && yearlyBooks) changeBooks(String(yearlyBooks));
    else if (goalUnit(t) !== goalUnit(type)) setTarget("");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await createGoalAction({ type, year: Number(year), month: type === "MONTHLY_BOOKS" ? Number(month) : null, genre: type === "GENRE_BOOKS" ? genre : null, target: target.normalize("NFKC") });
      if (!res.ok) return void toast.error(res.error);
      toast.success("目標を設定しました");
      setOpen(false);
      setTarget("");
      setBooks("");
      setType("YEARLY_BOOKS");
      router.refresh();
    });
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus /> 目標を追加
      </Button>
      <Sheet open={open} onOpenChange={setOpen} repositionInputs={false}>
        <SheetContent title="目標を設定">
          <form onSubmit={submit} className="space-y-4">
            <Field label="目標の種類" htmlFor="g-type">
              <NativeSelect id="g-type" value={type} onChange={(e) => changeType(e.target.value as GoalType)}>
                {GOAL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {GOAL_LABEL[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="年" htmlFor="g-year">
                <Input id="g-year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} />
              </Field>
              {type === "MONTHLY_BOOKS" ? (
                <Field label="月" htmlFor="g-month">
                  <NativeSelect id="g-month" value={month} onChange={(e) => setMonth(e.target.value)}>
                    {Array.from({ length: 12 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        {i + 1}月
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              ) : null}
            </div>
            {type === "GENRE_BOOKS" ? (
              <Field label="ジャンル" htmlFor="g-genre">
                <Input id="g-genre" list="g-genres" value={genre} onChange={(e) => setGenre(e.target.value)} required />
                <datalist id="g-genres">
                  {DEFAULT_GENRES.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </Field>
            ) : null}
            {type === "YEARLY_PAGES" ? (
              <Field label="冊数から計算" htmlFor="g-books" hint={`1冊${PAGES_PER_BOOK}ページとして、下の目標ページ数に入れます`}>
                <Input id="g-books" inputMode="numeric" value={books} onChange={(e) => changeBooks(e.target.value)} placeholder="80" />
              </Field>
            ) : null}
            <Field label={type === "YEARLY_PAGES" ? "目標ページ数" : type === "YEARLY_CHARS" ? "目標の字数" : "目標冊数"} htmlFor="g-target" hint={type === "YEARLY_CHARS" ? "執筆画面で書いた本文の字数を、自動で数えます" : undefined}>
              <Input id="g-target" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={type === "YEARLY_PAGES" ? "28000" : type === "YEARLY_CHARS" ? "200000" : "50"} required />
            </Field>
            <Button type="submit" size="lg" className="w-full" disabled={pending || !target}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              設定する
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}

export function GoalActions({ id, target }: { id: string; target: number }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(String(target));
  const [pending, start] = useTransition();
  return (
    <div className="flex">
      <Button variant="ghost" size="icon-sm" aria-label="目標値を変更" onClick={() => setEdit(true)}>
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="目標を削除"
        disabled={pending}
        onClick={() => {
          if (!window.confirm("この目標を削除しますか？")) return;
          start(async () => {
            const res = await deleteGoalAction(id);
            if (!res.ok) return void toast.error(res.error);
            router.refresh();
          });
        }}
      >
        <Trash2 />
      </Button>
      <Sheet open={edit} onOpenChange={setEdit} repositionInputs={false}>
        <SheetContent title="目標値を変更">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await updateGoalTargetAction(id, Number(value.normalize("NFKC")));
                if (!res.ok) return void toast.error(res.error);
                setEdit(false);
                router.refresh();
              });
            }}
          >
            <label htmlFor="goal-target" className="sr-only">
              目標値
            </label>
            <Input id="goal-target" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} className="h-14 text-center text-2xl" />
            <Button type="submit" size="lg" className="w-full" disabled={pending}>
              保存する
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
