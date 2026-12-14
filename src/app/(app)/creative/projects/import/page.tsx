import { PageHeader } from "@/components/layout/page-header";
import { ProjectImportForm } from "@/components/creative/project-import-form";

export const metadata = { title: "テキストから作品を作る" };

export default function NewProjectImportPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="📥 テキストから作品を作る" back="/creative/projects/new" />
      <ProjectImportForm projectId={null} />
    </div>
  );
}
