"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/ui/form-controls";
import { PAGE_FORMATS, PAGE_FORMAT_KEYS, parsePageFormat, type PageFormat } from "@/lib/page-format";
import { setPageFormatAction } from "@/server/actions/creative";

/** ページの形を選ぶ。選ぶとほかの画面のページ数も同じ形になる */
export function PageFormatSelect({ initial, onChange }: { initial: PageFormat; onChange?: (f: PageFormat) => void }) {
  const [value, setValue] = useState(initial);
  const [, start] = useTransition();
  const choose = (f: PageFormat) => {
    setValue(f);
    onChange?.(f);
    start(async () => {
      try {
        await setPageFormatAction(f);
      } catch {
        toast.error("ページの形を保存できませんでした");
      }
    });
  };
  return (
    <NativeSelect aria-label="ページの形" value={value} onChange={(e) => choose(parsePageFormat(e.target.value))} className="h-8 w-auto py-0 pr-8 pl-2 text-xs">
      {PAGE_FORMAT_KEYS.map((k) => (
        <option key={k} value={k}>
          {PAGE_FORMATS[k].label}
        </option>
      ))}
    </NativeSelect>
  );
}
