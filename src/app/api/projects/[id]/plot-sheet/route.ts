import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { plotSheets } from "@/server/services/plot-sheet";
import { toXlsx } from "@/server/services/workbook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 作品のプロット（章・シーンの 5W1H・感情・つながり）を Excel で書き出す。直して、プロットタブから取り込める */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await prisma.novelProject.findUnique({ where: { id }, select: { title: true } });
  if (!p) return new Response("作品が見つかりません", { status: 404 });
  try {
    const file = await toXlsx(await plotSheets(prisma, id));
    const name = `${p.title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 40)}-プロット-${format(new Date(), "yyyyMMdd")}.xlsx`;
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="plot.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[plot-sheet]", e);
    return new Response("書き出しに失敗しました", { status: 500 });
  }
}
