import Link from "next/link";
import { FileDown } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { ProjectForm } from "@/components/creative/project-forms";

export const metadata = { title: "新しい小説" };

export default function NewProjectPage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="✍️ 新しい小説" back />
      <p className="mb-4 text-sm text-muted-foreground">タイトルだけで作成できます。あらすじや人物はあとから少しずつ足していきましょう。</p>
      <ProjectForm />
      <Link href="/creative/projects/import" className="mt-6 flex items-center gap-2 rounded-xl border p-3 text-sm hover:bg-accent/40">
        <FileDown className="size-4 text-primary" />
        <span>
          <span className="font-medium">テキストから取り込んで作る</span>
          <span className="block text-muted-foreground">人物・世界観・章・シーン・メモなどを、まとめて読み込みます</span>
        </span>
      </Link>
    </div>
  );
}
