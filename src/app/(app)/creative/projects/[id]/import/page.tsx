import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { SectionTitle } from "@/components/books/bits";
import { ProjectImportForm } from "@/components/creative/project-import-form";

export const metadata = { title: "作品にデータを取り込む" };

export default async function ProjectImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await prisma.novelProject.findUnique({ where: { id }, select: { id: true, title: true } });
  if (!p) notFound();
  return (
    <section className="mx-auto max-w-2xl">
      <SectionTitle>📥 データを取り込む</SectionTitle>
      <ProjectImportForm projectId={p.id} projectTitle={p.title} />
    </section>
  );
}
