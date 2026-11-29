import { redirect } from "next/navigation";

/** 編集は詳細の画面の中で行う（?edit=1）。以前の URL から来たときはそちらへ移す */
export default async function EditRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/creative/notes/${id}?edit=1`);
}
