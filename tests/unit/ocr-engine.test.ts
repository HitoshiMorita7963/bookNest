import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const local = vi.fn(async () => ({ data: { text: "端末で読んだ文", confidence: 90 } }));
vi.mock("tesseract.js", () => ({ createWorker: async () => ({ setParameters: async () => {}, recognize: local }) }));

const { getOcrEngineName, recognizeText } = await import("@/lib/ocr/ocr-service");
const { contrastRange } = await import("@/lib/ocr/preprocess");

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
