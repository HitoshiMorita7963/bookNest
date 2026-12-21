import "server-only";
/**
 * AI 校正：誤字・脱字、文法、比喩の適切さを見て、指摘と直し方の案を返す。
 * 本文には書き込まない。ユーザーが「直す」を押したものだけを、画面の側で本文に入れる。
 */
import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { describeContext, writerContext } from "./writer";
import { getProvider } from "./provider";

export const AI_PROOF_TYPES = { typo: "誤字・脱字", grammar: "文法", metaphor: "比喩", other: "その他" } as const;
export type AiProofType = keyof typeof AI_PROOF_TYPES;
export interface AiProofIssue {
  type: AiProofType;
  /** 本文からそのまま抜き出した、直す部分 */
  quote: string;
  /** quote と置き換える文。直さなくてよい（考えてほしいだけの）ときは空 */
  suggestion: string;
  reason: string;
}

/** 一度に見る本文の長さ */
export const AI_PROOF_MAX_CHARS = 12000;
const MAX_ISSUES = 40;

const SYSTEM = `あなたは日本語の小説の校正者です。作者の文章を読み、直したほうがよいところを指摘します。
見るもの：
- typo：誤字・脱字・変換ミス・衍字（同じ字の重なり）
- grammar：文法の誤り（ねじれた文、主語と述語の不一致、助詞の誤り、係り受けのわかりにくさ、時制の乱れ）
- metaphor：比喩が不自然・意味が通らない・使い古されている（陳腐）・場面や視点人物に合っていない
- other：意味の取り違えになりそうな表記、慣用句・ことわざの誤用など
守ること：
- 文体の好み（文の長さ、です・ます調かどうか、意図的なくずし、セリフの口語・方言・言い間違い）は直さない。
- 自信のある指摘だけを出す。よい文章なら、指摘は少なくてよい（0件でもよい）。
- quote は本文から「そのまま」抜き出す（1字も変えない）。直す部分を含む短い範囲（ふつうは1文以内、80字以内）にする。
- suggestion は quote をそのまま置き換えられる文にする（quote の外の文章は入れない）。比喩の指摘で案が1つに決まらないときは、案を1つ示す。
- reason は、なぜ直すとよいかを短く（60字以内）書く。
- ルビ（|漢字《かんじ》）・傍点（《《強調》》）の記法は誤りではない。`;

const SCHEMA = {
  type: "object",
  properties: {
    issues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: Object.keys(AI_PROOF_TYPES) },
          quote: { type: "string" },
          suggestion: { type: "string" },
          reason: { type: "string" },
        },
        required: ["type", "quote", "suggestion", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["issues"],
  additionalProperties: false,
};

export function proofreadPrompt(context: string, text: string) {
  return `${context}\n--- 校正する本文 ---\n${text}\n--- ここまで ---\n\n「校正する本文」を校正してください。作品の設定は、比喩が場面に合っているかを見るためのものです。`;
}

/** AI の指摘のうち、本文に見つかるものだけを残す（同じ指摘は1つに） */
export function keepFound(issues: AiProofIssue[], text: string): AiProofIssue[] {
  const seen = new Set<string>();
  return issues
    .filter((i): i is AiProofIssue => !!i && typeof i.quote === "string" && i.quote.length > 0 && i.type in AI_PROOF_TYPES)
    .map((i) => ({ type: i.type, quote: i.quote, suggestion: i.suggestion === i.quote ? "" : (i.suggestion ?? ""), reason: (i.reason ?? "").slice(0, 200) }))
    .filter((i) => text.includes(i.quote) && !seen.has(i.quote) && seen.add(i.quote))
    .slice(0, MAX_ISSUES);
}

export async function proofreadScene(db: Db, sceneId: string, text: string): Promise<{ issues: AiProofIssue[] }> {
  if (!text.trim()) throw new AppError("校正する本文がありません", "VALIDATION");
  if (text.length > AI_PROOF_MAX_CHARS) throw new AppError(`AIで一度に校正できるのは${AI_PROOF_MAX_CHARS.toLocaleString()}字までです。範囲を選んでからお試しください`, "VALIDATION");
  const ctx = await writerContext(db, sceneId);
  // 前のシーンの終わりは校正には要らない
  const res = await getProvider().json<{ issues: AiProofIssue[] }>({ system: SYSTEM, prompt: proofreadPrompt(describeContext({ ...ctx, prevSceneTail: null }), text), schema: SCHEMA });
  return { issues: keepFound(Array.isArray(res?.issues) ? res.issues : [], text) };
}
