import Link from "next/link";
import { BookOpen, CalendarDays, ChevronLeft, ChevronRight, PenLine, Sparkles, Target, TrendingUp } from "lucide-react";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/layout/page-header";
import { PeriodTabs, StatTile } from "@/components/stats/period-tabs";
import { BarList, ColumnChart } from "@/components/stats/charts";
import { ReadingHeatmap } from "@/components/stats/heatmap";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { EmptyState } from "@/components/books/bits";
import { STATS_UNIT_LABEL, getStatsView, parseStatsView, type StatsUnit } from "@/server/services/stats-view";
import { formatNumber } from "@/lib/utils";

export const metadata = { title: "統計" };

/** 内訳の区切り */
const BUCKET_LABEL: Record<StatsUnit, string> = { month: "日別", year: "月別", last12: "月別", all: "年別" };

const monthName = (key: string) => `${key.slice(0, 4)}年${Number(key.slice(5, 7))}月`;
const dayName = (key: string) => `${Number(key.slice(5, 7))}月${Number(key.slice(8, 10))}日`;

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ period?: string; month?: string; year?: string }> }) {
  const view = parseStatsView(await searchParams);
  const { unit } = view;
  const data = await getStatsView(prisma, view);
  const { summary, writing, prev, yearSummary, buckets, genres, ratings, heat, nav } = data;
  const hasAny = summary.books > 0 || summary.pagesRead > 0 || writing.chars > 0;

  const chart = buckets.map(({ label, books, pages, chars }) => ({ label, books, pages, chars }));

  const title = unit === "month" ? monthName(view.key) : unit === "year" ? `${view.key}年` : STATS_UNIT_LABEL[unit];
  const by = BUCKET_LABEL[unit];
  const prevLabel = unit === "month" ? "前月" : "前年";
  const versus = (n: number | undefined, u: string) => (prev ? `${prevLabel} ${formatNumber(n ?? 0)}${u}` : undefined);
  const bucketName = (key: string) => (unit === "month" ? dayName(key) : unit === "all" ? `${key}年` : monthName(key));
  const bucketHref = (key: string) => (unit === "all" ? `/stats?year=${key}` : unit === "month" ? null : `/stats?month=${key}`);

  const table = (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1.5 font-normal">{unit === "month" ? "日" : unit === "all" ? "年" : "月"}</th>
            <th className="py-1.5 text-right font-normal">読了冊数</th>
            <th className="py-1.5 text-right font-normal">ページ数</th>
            <th className="py-1.5 text-right font-normal">執筆字数</th>
          </tr>
        </thead>
        <tbody>
          {(unit === "month" ? buckets : [...buckets].reverse()).map((b) => {
            const href = bucketHref(b.key);
            const empty = !b.books && !b.pages && !b.chars;
            return (
              <tr key={b.key} className={empty ? "border-t text-muted-foreground" : "border-t"}>
                <td className={href ? "" : "py-1.5"}>
                  {href && !empty ? (
                    <Link href={href} className="flex min-h-11 items-center text-primary hover:underline">
                      {bucketName(b.key)}
                    </Link>
                  ) : (
                    <span className={href ? "flex min-h-11 items-center" : undefined}>{bucketName(b.key)}</span>
                  )}
                </td>
                <td className="text-right">{b.books}</td>
                <td className="text-right">{formatNumber(b.pages)}</td>
                <td className="text-right">{formatNumber(b.chars)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div>
      <PageHeader title="統計" />
      <div className="space-y-5">
        <PeriodTabs value={unit} options={STATS_UNIT_LABEL} base="/stats" />

        {unit === "month" || unit === "year" ? (
          <div>
            <div className="flex items-center justify-between">
              <Step unit={unit} to={nav.prev} label={unit === "month" ? "前の月" : "前の年"}>
                <ChevronLeft />
              </Step>
              <h2 className="text-xl font-bold tabular-nums">{title}</h2>
              <Step unit={unit} to={nav.next} label={unit === "month" ? "次の月" : "次の年"}>
                <ChevronRight />
              </Step>
            </div>
            {unit === "month" || !data.isCurrent ? (
              <div className="flex justify-center gap-5 text-sm text-primary">
                {unit === "month" ? (
                  <Link href={`/stats?year=${view.key.slice(0, 4)}`} className="flex min-h-11 items-center hover:underline">
                    {view.key.slice(0, 4)}年の月別を見る
                  </Link>
                ) : null}
                {!data.isCurrent ? (
                  <Link href={`/stats?period=${unit}`} className="flex min-h-11 items-center hover:underline">
                    {unit === "month" ? "今月へ" : "今年へ"}
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile label="読了冊数" value={formatNumber(summary.books)} unit="冊" sub={versus(prev?.summary.books, "冊")} />
          <StatTile label="読んだページ" value={formatNumber(summary.pagesRead)} unit="p" sub={versus(prev?.summary.pagesRead, "p")} />
          <StatTile label="平均評価" value={summary.avgRating ? summary.avgRating.toFixed(1) : "—"} unit={summary.avgRating ? "★" : undefined} />
          <StatTile label="平均読了日数" value={summary.avgDays ? summary.avgDays.toFixed(1) : "—"} unit={summary.avgDays ? "日" : undefined} />
          <StatTile label="平均ページ数" value={summary.avgPages ? formatNumber(summary.avgPages) : "—"} unit={summary.avgPages ? "p" : undefined} />
          <StatTile label="読書時間" value={summary.minutes ? (summary.minutes / 60).toFixed(1) : "—"} unit={summary.minutes ? "時間" : undefined} sub="記録した分のみ" />
          {unit === "year" ? (
            <StatTile label="1か月の平均" value={data.booksPerMonth != null ? data.booksPerMonth.toFixed(1) : "—"} unit={data.booksPerMonth != null ? "冊" : undefined} />
          ) : (
            <StatTile
              label={unit === "month" ? `${view.key.slice(0, 4)}年の読了` : "今年の読了"}
              value={formatNumber(yearSummary.books)}
              unit="冊"
              sub={`${formatNumber(yearSummary.pagesRead)}ページ`}
            />
          )}
          {data.isCurrent ? <StatTile label="連続読書" value={String(data.streak)} unit="日" /> : <StatTile label="読書した日" value={String(data.readingDays)} unit="日" sub="進捗を記録した日" />}
        </div>

        {summary.missingPageCount > 0 ? (
          <p className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
            ページ数が登録されていない読了本が{summary.missingPageCount}冊あり、読んだページには含まれていません。本の編集画面でページ数を入力すると集計に入ります。
          </p>
        ) : null}

        {!hasAny ? (
          <EmptyState icon="📊" title={`${title}の記録はまだありません`} description="本を読み進めて進捗を記録したり、読了すると統計が表示されます。" />
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {unit === "month" ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <BookOpen className="size-5 text-primary" /> 読了した本
                </CardTitle>
              </CardHeader>
              <CardContent>
                {data.books.length ? (
                  <ul className="divide-y">
                    {data.books.map((b) => (
                      <li key={b.recordId}>
                        <Link href={`/books/${b.id}`} className="flex min-h-11 items-center gap-3 py-1.5 text-sm hover:underline">
                          <span className="min-w-0 flex-1 truncate">{b.title}</span>
                          {b.rating ? <span className="shrink-0 text-muted-foreground">★{b.rating}</span> : null}
                          <span className="shrink-0 text-muted-foreground tabular-nums">{dayName(b.day)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">読了した本がありません</p>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>{by}読了冊数</CardTitle>
                {unit === "year" && summary.books ? (
                  <Link href={`/books?finishedYear=${view.key}&status=COMPLETED`} className="text-sm text-primary hover:underline">
                    読了した本
                  </Link>
                ) : null}
              </CardHeader>
              <CardContent>
                <ColumnChart data={chart} xKey="label" yKey="books" unit="冊" label={`${by}読了冊数のグラフ`} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{by}ページ数</CardTitle>
            </CardHeader>
            <CardContent>
              <ColumnChart data={chart} xKey="label" yKey="pages" unit="ページ" label={`${by}ページ数のグラフ`} />
              <p className="mt-2 text-xs text-muted-foreground">進捗を記録せずに読了した本のページは、読了日に入れています</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>ジャンル別</CardTitle>
            </CardHeader>
            <CardContent>
              {genres.length ? <BarList data={genres.slice(0, 10)} unit="冊" /> : <p className="text-sm text-muted-foreground">読了した本がありません</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>評価分布</CardTitle>
            </CardHeader>
            <CardContent>
              <BarList data={ratings.map((r) => ({ name: r.label, value: r.count }))} unit="冊" />
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              <PenLine className="size-5 text-primary" /> 執筆
            </CardTitle>
            <Link href="/goals" className="text-sm text-primary hover:underline">
              目標
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <StatTile label="書いた字数" value={formatNumber(writing.chars)} unit="字" sub={prev?.writing.chars ? versus(prev.writing.chars, "字") : undefined} />
              <StatTile label="書いた日数" value={formatNumber(writing.days)} unit="日" sub={writing.days ? `1日平均 ${formatNumber(writing.perDay)}字` : undefined} />
            </div>
            <div>
              <p className="mb-2 text-sm text-muted-foreground">{by}の執筆字数</p>
              <ColumnChart data={chart} xKey="label" yKey="chars" unit="字" label={`${by}執筆字数のグラフ`} />
            </div>
            <p className="text-xs text-muted-foreground">2027年1月2日から記録しています。削った分は引かず、貼り付けた分は入れません（空白・ルビは除く）</p>
          </CardContent>
        </Card>

        {unit === "month" ? (
          <details className="rounded-xl border bg-card">
            <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-medium">日別データを表で見る</summary>
            <div className="px-4 pb-4">{table}</div>
          </details>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle>{unit === "all" ? "年ごとの記録" : "月ごとの記録"}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-1 text-xs text-muted-foreground">{unit === "all" ? "年" : "月"}を押すと、その{unit === "all" ? "年" : "月"}の統計を開きます</p>
                {table}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  <CalendarDays className="size-5 text-primary" /> 読書カレンダー（{unit === "year" ? title : "過去1年"}）
                </CardTitle>
                <Link href={unit === "year" ? `/calendar?year=${view.key}` : "/calendar"} className="text-sm text-primary hover:underline">
                  詳しく
                </Link>
              </CardHeader>
              <CardContent>
                <ReadingHeatmap activity={heat.activity} from={heat.from} to={heat.to} />
              </CardContent>
            </Card>
          </>
        )}

        <nav className="grid gap-2 sm:grid-cols-3">
          {[
            { href: "/goals", label: "目標", icon: Target },
            { href: "/insights", label: "読書傾向分析", icon: TrendingUp },
            { href: "/life", label: "私の読書人生", icon: Sparkles },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 hover:bg-accent/50">
              <l.icon className="size-5 text-primary" />
              <span className="flex-1 font-medium">{l.label}</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}

/** 前後の月・年へ移るボタン。その先に記録がないときは出さない */
function Step({ unit, to, label, children }: { unit: "month" | "year"; to: string | null; label: string; children: React.ReactNode }) {
  if (!to) return <span className="size-11" />;
  return (
    <Link href={`/stats?${unit}=${to}`} scroll={false} className="flex size-11 items-center justify-center rounded-full hover:bg-accent" aria-label={label}>
      {children}
    </Link>
  );
}
