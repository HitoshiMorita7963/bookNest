/** シーン同士のつながりの種類（プロットのマップ）。画面とサーバーの両方で使う */
export const SCENE_LINK_KINDS = ["伏線", "原因", "対比", "回想", "並行", "その他"] as const;
export type SceneLinkKind = (typeof SCENE_LINK_KINDS)[number];
/** つながりの説明（from → to の向きで読む） */
export const SCENE_LINK_LABEL: Record<SceneLinkKind, { label: string; hint: string }> = {
  伏線: { label: "伏線 → 回収", hint: "このシーンの伏線が、つなげた先で回収される" },
  原因: { label: "原因 → 結果", hint: "このシーンの出来事が、つなげた先の原因になる" },
  対比: { label: "対比", hint: "2つのシーンを比べて読ませる" },
  回想: { label: "回想", hint: "つなげた先で、このシーンを思い出す" },
  並行: { label: "同時に起きている", hint: "別の場所で同じころに起きている" },
  その他: { label: "つながり", hint: "そのほかの関係" },
};
