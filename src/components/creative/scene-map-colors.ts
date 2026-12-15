import type { SceneLinkKind } from "@/lib/scene-links";

const CHAPTER_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
export const chapterColor = (i: number) => CHAPTER_COLORS[i % CHAPTER_COLORS.length];

export const KIND_COLOR: Record<SceneLinkKind, string> = {
  伏線: "#d97706",
  原因: "#dc2626",
  対比: "#7c3aed",
  回想: "#0891b2",
  並行: "#16a34a",
  その他: "var(--muted-foreground)",
};
