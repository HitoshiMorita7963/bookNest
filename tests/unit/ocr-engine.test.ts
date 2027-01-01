import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const local = vi.fn(async () => ({ data: { text: "端末で読んだ文", confidence: 90 } }));
vi.mock("tesseract.js", () => ({ createWorker: async () => ({ setParameters: async () => {}, recognize: local }) }));

const { forgetServerFailure, getOcrEngineName, recognizeText } = await import("@/lib/ocr/ocr-service");
const { contrastRange, ocrScale } = await import("@/lib/ocr/preprocess");

let saved: string | null;
let available: boolean;
let post: () => Response;
beforeEach(() => {
  saved = null;
  available = false;
  local.mockClear();
  vi.stubGlobal("localStorage", { getItem: () => saved });
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => (init?.method === "POST" ? post() : Response.json({ serverAvailable: available, defaultEngine: available ? "server" : "tesseract" })));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OCR engine", () => {
  it("uses the server only when it is set up, even if the device remembers choosing it", async () => {
    saved = "server";
    expect(await getOcrEngineName()).toBe("tesseract");
    available = true;
    expect(await getOcrEngineName()).toBe("server");
    saved = "tesseract";
    expect(await getOcrEngineName()).toBe("tesseract");
  });

  it("reads on the device when the server fails", async () => {
    available = true;
    const image = new Blob(["x"], { type: "image/png" });
    post = () => Response.json({ ok: true, text: "サーバーで読んだ文", confidence: 80 });
    expect(await recognizeText(image, { direction: "vertical" })).toMatchObject({ text: "サーバーで読んだ文", engine: "server" });
    expect(local).not.toHaveBeenCalled();
    post = () => Response.json({ ok: false, error: "x" }, { status: 502 });
    expect(await recognizeText(image, { direction: "vertical" })).toMatchObject({ text: "端末で読んだ文", engine: "tesseract" });
  });
});

describe("after the server failed", () => {
  it("reads on the device for an hour without sending the image again", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    available = true;
    post = vi.fn(() => Response.json({ ok: false, error: "x" }, { status: 502 }));
    const image = new Blob(["x"], { type: "image/png" });
    await recognizeText(image, { direction: "vertical" });
    await recognizeText(image, { direction: "vertical" });
    expect(post).toHaveBeenCalledTimes(1);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 61 * 60 * 1000);
    expect(await getOcrEngineName()).toBe("server");
    vi.mocked(Date.now).mockReturnValue(now);
    expect(await getOcrEngineName()).toBe("tesseract");
    forgetServerFailure();
    expect(await getOcrEngineName()).toBe("server");
  });
});

describe("image size for OCR", () => {
  it("shrinks camera photos and enlarges small areas", () => {
    expect(Math.round(3628 * ocrScale(2722, 3628))).toBe(2400);
    expect(ocrScale(1000, 2000)).toBe(1);
    expect(ocrScale(450, 600)).toBe(2);
    expect(Math.round(1258 * ocrScale(469, 1258))).toBe(2400);
  });
});

describe("contrast range", () => {
  const hist = (parts: Record<number, number>) => {
    const h = new Uint32Array(256);
    for (const [v, n] of Object.entries(parts)) h[Number(v)] = n;
    return h;
  };
  it("finds the ink even when it covers about 1% of the page", () => {
    expect(contrastRange(hist({ 40: 100, 230: 4900, 240: 5000 }), 10_000)).toEqual({ lo: 40, hi: 240 });
  });
  it("does not stretch the unevenness of blank paper", () => {
    expect(contrastRange(hist({ 236: 5000, 240: 5000 }), 10_000)).toEqual({ lo: 160, hi: 240 });
  });
});
