"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const noSubscribe = () => () => undefined;

/** 編集中の「更新する」の置き場所の id（詳細の画面の一番下に置く） */
export const EDIT_SUBMIT_SLOT = "edit-submit";

/** 詳細の画面の中で編集するとき、「更新する」を画面の下（関連する情報を見終えた位置）に出すための置き場所 */
export function EditSubmitSlot() {
  return <div id={EDIT_SUBMIT_SLOT} />;
}

/**
 * children を slotId の要素の中に出す。置き場所はサーバーの描画にあるので、画面に出たあと（クライアント）で探す。
 * slotId がなければ、その場に出す。
 */
export function SlotPortal({ slotId, children }: { slotId: string; children: React.ReactNode }) {
  const el = useSyncExternalStore(noSubscribe, () => document.getElementById(slotId), () => null);
  return el ? createPortal(children, el) : null;
}
