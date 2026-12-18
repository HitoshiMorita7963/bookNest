import Link from "next/link";
import { formatPages } from "@/lib/manuscript";
import { FileDown } from "lucide-react";
import { prisma } from "@/lib/db";
import { projectToc } from "@/server/services/writing";
import { SectionTitle } from "@/components/books/bits";
import { ChapterSheetButton } from "@/components/creative/project-forms";
import { ProjectToc, ResumeCard } from "@/components/writing/project-toc";
import { Button } from "@/components/ui/button";

export const metadata = { title: "本文" };

export default async function ChaptersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const toc = await projectToc(prisma, id);
  return (
    <div className="space-y-4">
      <ResumeCard toc={toc} />
      <section>
        <SectionTitle
          action={
            <div className="flex gap-2">
              {toc.chapters.length ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/print/projects/${id}`}>
                    <FileDown /> 書き出す
                  </Link>
                </Button>
              ) : null}
              <ChapterSheetButton projectId={id} />
            </div>
          }
        >
          <span className="whitespace-nowrap">📖 本文</span>{" "}
          <span className="text-sm font-normal whitespace-nowrap text-muted-foreground">
            {toc.totalChars.toLocaleString()}字{toc.totalLines ? `・${formatPages(toc.totalLines)}` : ""}
          </span>
        </SectionTitle>
        <ProjectToc projectId={id} toc={toc} manage />
      </section>
    </div>
  );
}
