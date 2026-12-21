/**
 * 章・シーンのプロット：5W1H と人物の感情。
 * 「何を（出来事）」は章・シーンの summary（概要）をそのまま使い、ここには入れない。
 * 感情は人物ごとに「流れ」として残す：1つの段階に感情をいくつでも、段階（変化）もいくつでも。
 */
import { z } from "zod";

const text = (max: number) => z.string().max(max).default("").transform((v) => v.trim());

export const emotionBeatSchema = z.object({
  /** この段階の感情（いくつでも） */
  emotions: z.array(z.string().trim().min(1).max(20)).max(12).default([]),
  /** 変化のきっかけ・そのときの様子 */
  note: text(300),
});

export const characterEmotionSchema = z
  .object({
    /** 作品に登録した人物。登録していない人物は name だけ */
    characterId: z.string().max(50).nullish(),
    name: text(60),
    beats: z.array(emotionBeatSchema).max(12).default([]),
  })
  .refine((v) => v.characterId || v.name, { message: "人物を選んでください" });

export const planSchema = z.object({
  /** いつ */
  when: text(500),
  /** どこで */
  where: text(500),
  /** 誰が：作品の人物 ＋ 登録していない人物（自由入力） */
  who: z.object({ characterIds: z.array(z.string().max(50)).max(50).default([]), others: text(300) }).default({ characterIds: [], others: "" }),
  /** なぜ（目的・動機） */
  why: text(2000),
  /** どのように（手段・展開・見せ方） */
  how: text(2000),
  /** 人物の感情の流れ */
  emotions: z.array(characterEmotionSchema).max(30).default([]),
  /** 作中の時間の順番（プロットの「時系列」で並べ替えたシーンだけ）。なければ本文の順 */
  storyOrder: z.number().int().min(0).max(1_000_000).nullable().default(null),
});

export type Plan = z.output<typeof planSchema>;
export type PlanInput = z.input<typeof planSchema>;
export type CharacterEmotion = Plan["emotions"][number];
export type EmotionBeat = CharacterEmotion["beats"][number];

export const emptyPlan = (): Plan => planSchema.parse({});

/** 保存されている JSON を読む。壊れていたら空にする（画面を落とさない） */
export function parsePlan(raw: string | null | undefined): Plan {
  if (!raw) return emptyPlan();
  try {
    const r = planSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : emptyPlan();
  } catch {
    return emptyPlan();
  }
}

/** 何も書いていないか（保存時は null にする） */
export function isEmptyPlan(p: Plan): boolean {
  return p.storyOrder == null && !p.when && !p.where && !p.why && !p.how && !p.who.characterIds.length && !p.who.others && !p.emotions.some((e) => e.beats.some((b) => b.emotions.length || b.note));
}

/** よく使う感情（タップで選ぶ）。ここにない感情は自由に入力できる */
export const EMOTION_GROUPS: { label: string; emotions: string[] }[] = [
  { label: "喜び", emotions: ["喜び", "安堵", "期待", "誇り", "感謝", "愛しさ", "憧れ", "高揚"] },
  { label: "怒り", emotions: ["怒り", "苛立ち", "悔しさ", "嫉妬", "反発", "軽蔑"] },
  { label: "悲しみ", emotions: ["悲しみ", "寂しさ", "喪失感", "後悔", "失望", "孤独", "罪悪感"] },
  { label: "恐れ", emotions: ["不安", "恐怖", "焦り", "緊張", "戸惑い", "迷い", "疑い"] },
  { label: "そのほか", emotions: ["驚き", "決意", "覚悟", "諦め", "恥ずかしさ", "好奇心", "懐かしさ", "無関心", "空虚"] },
];

/** 「いつ」のよく使う言い方（タップで書き足す） */
export const whenSuggestions = (unit: "章" | "シーン") => ["朝", "昼", "夕方", "夜", "深夜", `前の${unit}の直後`, "翌日", "数日後", "数年後", "回想"];
