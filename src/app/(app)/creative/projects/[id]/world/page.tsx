import { prisma } from "@/lib/db";
import { EmptyState, SectionTitle } from "@/components/books/bits";
import { DeleteItemButton, TermRuleSheetButton, WorldSheetButton } from "@/components/creative/project-forms";
import { WORLD_CATEGORIES } from "@/lib/constants";

export const metadata = { title: "世界観" };

export default async function WorldPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [items, rules] = await Promise.all([
    prisma.worldSetting.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" }, include: { _count: { select: { links: true } } } }),
    prisma.termRule.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" } }),
  ]);
  const order = new Map(WORLD_CATEGORIES.map((c, i) => [c, i]));
  const groups = [...new Set(items.map((w) => w.category))].sort((a, b) => (order.get(a as never) ?? 99) - (order.get(b as never) ?? 99));
  return (
    <div className="space-y-8">
    <section>
      <SectionTitle action={<WorldSheetButton projectId={id} />}>🌍 世界観・設定</SectionTitle>
      {items.length === 0 ? (
        <EmptyState icon="🌍" title="まだ世界観の設定がありません" description="舞台となる場所・歴史・文化・技術・魔法などを項目ごとに残せます。" />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g}>
              <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{g}</h3>
              <ul className="space-y-2">
                {items
                  .filter((w) => w.category === g)
                  .map((w) => (
                    <li key={w.id} className="rounded-2xl border bg-card p-4">
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 font-semibold">{w.title}</p>
                        <WorldSheetButton projectId={id} world={{ id: w.id, title: w.title, category: w.category, content: w.content }} />
                        <DeleteItemButton kind="world" id={w.id} label={`「${w.title}」`} />
                      </div>
                      {w.content ? <p className="prose-note mt-1 text-sm text-foreground/85">{w.content}</p> : null}
                      {w._count.links ? <p className="mt-1 text-xs text-muted-foreground">📚 参考資料 {w._count.links}</p> : null}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
    <section aria-label="表記の決まり">
      <SectionTitle action={<TermRuleSheetButton projectId={id} />}>📏 表記の決まり</SectionTitle>
      <p className="-mt-2 mb-3 text-sm text-muted-foreground">「ひとり → 一人」のように決めておくと、執筆画面の「校正」で、決まりと違う書き方を知らせます。</p>
      {rules.length === 0 ? (
        <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">まだ決まりがありません。人物名・地名の書き方や、漢字とひらがなの使い分けを登録できます。</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {rules.map((r) => (
            <li key={r.id} className="flex items-start gap-2 p-3">
              <div className="min-w-0 flex-1 text-sm">
                <p>
                  <span className="text-muted-foreground line-through decoration-muted-foreground/50">{r.variants.split("\n").join("、")}</span>
                  <span className="mx-1.5 text-muted-foreground">→</span>
                  <span className="font-semibold">{r.preferred}</span>
                </p>
                {r.note ? <p className="text-xs text-muted-foreground">{r.note}</p> : null}
              </div>
              <TermRuleSheetButton projectId={id} rule={{ id: r.id, preferred: r.preferred, variants: r.variants.split("\n").join("、"), note: r.note ?? "" }} />
              <DeleteItemButton kind="term" id={r.id} label={`表記の決まり「${r.preferred}」`} />
            </li>
          ))}
        </ul>
      )}
    </section>
    </div>
  );
}