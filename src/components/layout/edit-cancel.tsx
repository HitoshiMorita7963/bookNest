import Link from "next/link";
import { Button } from "@/components/ui/button";

/** 詳細の画面の中で編集しているときの「キャンセル」（表示に戻す。戻るで編集中に戻らないよう replace） */
export function EditCancelButton({ href }: { href: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link href={href} replace scroll={false}>
        キャンセル
      </Link>
    </Button>
  );
}
