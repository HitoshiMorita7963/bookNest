import { describe, expect, it, vi } from "vitest";
import { BookMetadataService, type BookMetadata, type MetadataProvider } from "@/server/services/metadata";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const meta = (m: Partial<BookMetadata>): BookMetadata => ({ title: "こころ", authors: [], source: "x", coverImage: "https://example.test/c.jpg", ...m });

function provider(name: string, delay: number, result: Partial<BookMetadata> | null, slow = false): MetadataProvider & { calls: number } {
  const p = {
    name,
    slow,
    calls: 0,
    async lookupIsbn() {
      p.calls++;
      await wait(delay);
      return result ? meta({ source: name, ...result }) : null;
    },
  };
  return p;
}

describe("ISBN の書誌の取得", () => {
  it("プロバイダに同時に問い合わせ、優先順にマージする（待ち時間は合計ではなく最も遅いもの）", async () => {
    const a = provider("A", 150, { title: "こころ", pageCount: null });
    const b = provider("B", 150, { title: "別の題", pageCount: 320, publisher: "新潮社" });
    const c = provider("C", 150, { title: "x", description: "あらすじ" });
    const svc = new BookMetadataService([a, b, c]);
    const t = Date.now();
    const r = await svc.lookupIsbn("9784101010014");
    expect(Date.now() - t).toBeLessThan(400);
    expect(r).toMatchObject({ title: "こころ", pageCount: 320, publisher: "新潮社", description: "あらすじ", isbn13: "9784101010014", source: "A" });
  });

  it("遅いプロバイダは、ほかで見つかったときは少しだけ待ち、見つからないときは最後まで待つ", async () => {
    const found = new BookMetadataService([provider("A", 10, { title: "こころ" }), provider("NDL", 5000, { title: "x", pageCount: 300 }, true)]);
    const t = Date.now();
    const r = await found.lookupIsbn("9784101010038");
    expect(Date.now() - t).toBeLessThan(2500);
    expect(r?.pageCount ?? null).toBeNull();

    const onlySlow = new BookMetadataService([provider("A", 10, null), provider("NDL", 300, { title: "国会図書館だけ" }, true)]);
    expect((await onlySlow.lookupIsbn("9784101010045"))?.title).toBe("国会図書館だけ");
  }, 10_000);

  it("同じ ISBN の結果は使い回し、受け取った側で書き換えても影響しない", async () => {
    const a = provider("A", 10, { title: "坊っちゃん" });
    const svc = new BookMetadataService([a]);
    const first = await svc.lookupIsbn("9784101010052");
    first!.title = "書き換え";
    const second = await svc.lookupIsbn("978-4-10-101005-2");
    expect(second?.title).toBe("坊っちゃん");
    expect(a.calls).toBe(1);
  });

  it("どこにもなければ null（キャッシュしない）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    try {
      const a = provider("A", 10, null);
      const svc = new BookMetadataService([a]);
      expect(await svc.lookupIsbn("9784101010069")).toBeNull();
      expect(await svc.lookupIsbn("9784101010069")).toBeNull();
      expect(a.calls).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
