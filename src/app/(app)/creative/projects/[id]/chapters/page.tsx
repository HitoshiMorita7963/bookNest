import Link from "next/link";
import { PAGE_FORMATS, formatPages } from "@/lib/page-format";
import { currentPageFormat } from "@/server/page-format";
import { FileDown } from "lucide-react";
import { prisma } from "@/lib/db";
import { projectToc } from "@/server/services/writing";
import { SectionTitle } from "@/components/books/bits";
import { ChapterSheetButton } from "@/components/creative/project-forms";
import { PageFormatSelect } from "@/components/writing/page-format-select";
import { BookmarkCard, ProjectToc, ResumeCard } from "@/components/writing/project-toc";
import { projectBookmark } from "@/server/services/bookmark";
import { Button } from "@/components/ui/button";
import { ContestList } from "@/components/creative/contest-list";
import { projectContests } from "@/server/services/contest";

export const metadata = { title: "本文" };

export default async function ChaptersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const format = await currentPageFormat();
  const [toc, contests, bookmark] = await Promise.all([projectToc(prisma, id, PAGE_FORMATS[format].cols), projectContests(prisma, id), projectBookmark(prisma, id)]);
  return (
    <div className="space-y-4">
      <ResumeCard toc={toc} />
      <BookmarkCard bookmark={bookmark} />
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
            {toc.totalChars.toLocaleString()}字
          </span>
        </SectionTitle>
        {toc.totalLines ? (
          <div className="mb-2 flex items-center gap-2 text-sm">
            <PageFormatSelect initial={format} />
            <span className="text-muted-foreground">
              で全体 <span className="font-semibold text-foreground tabular-nums">{formatPages(toc.totalLines, format)}</span>
            </span>
          </div>
        ) : null}
        {contests.length ? (
          <details className="mb-3 rounded-2xl border bg-card/50 px-3 py-2" open>
            <summary className="cursor-pointer text-sm font-semibold">🏆 応募先の規定（{contests.length}）</summary>
            <div className="mt-2">
              <ContestList projectId={id} contests={contests} />
            </div>
          </details>
        ) : null}
        <ProjectToc projectId={id} toc={toc} format={format} manage />
      </section>
    </div>
  );
}
