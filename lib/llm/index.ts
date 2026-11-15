// AI 호출 관문 — 앱의 모든 AI 호출은 이 callLLM 하나를 지납니다 (절대 규칙 4).
// 다른 파일에서 @anthropic-ai/sdk 를 import 하지 마세요. scripts/audit-safety.mjs 가 검사합니다.

import Anthropic from "@anthropic-ai/sdk";
import budgetConfig from "@/config/budget.json";
import { getStore, newId } from "@/lib/data";
import { redactPII } from "@/lib/privacy";
import type { Tier } from "@/lib/types";
import { costUsd, decideTier, monthSpend, type BudgetRule } from "./budget";
import { loadPrompt } from "./prompts";

export interface LLMRequest {
  purpose: string; // 목적: 기록·비중 집계에 씀 (예: "summarize")
  tier: Tier; // FAST · MAIN · DEEP
  prompt: string; // prompts/<이름>.md
  vars?: Record<string, string | number>;
  maxOutputTokens?: number; // 본문 상한 ("생각" 몫과 별도)
  /** 키가 없거나, 예산을 다 썼거나, 오류일 때 쓸 문장 틀 */
  fallback: () => string;
}

export interface LLMResult {
  text: string;
  usedFallback: boolean;
  tier: Tier;
  note: string | null; // 왜 문장 틀을 썼는지, 등급을 낮췄는지
  stopReason: string | null;
}

const MAX_CONTINUATIONS = 2;

function envNum(name: string): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) ? v : 0;
}

export async function getBudgetRule(): Promise<BudgetRule> {
  const s = await getStore().get("settings", "settings");
  return {
    monthlyBudgetUsd: s?.monthlyBudgetUsd ?? budgetConfig.monthlyBudgetUsd,
    downgradeAt: budgetConfig.downgradeAt,
    stopAt: budgetConfig.stopAt,
  };
}

/** AI를 쓸 준비가 됐는지(키·모델 ID). 값 자체는 절대 돌려주지 않습니다. */
export function llmReadiness(): { hasKey: boolean; models: Record<Tier, boolean> } {
  return {
    hasKey: Boolean(process.env.ANTHROPIC_API_KEY),
    models: {
      FAST: Boolean(process.env.MODEL_FAST),
      MAIN: Boolean(process.env.MODEL_MAIN),
      DEEP: Boolean(process.env.MODEL_DEEP),
    },
  };
}

async function record(
  req: LLMRequest,
  tier: Tier,
  model: string,
  inputTokens: number,
  outputTokens: number,
  fallback: boolean,
  note: string | null,
): Promise<void> {
  const cost = costUsd(
    inputTokens,
    outputTokens,
    envNum(`PRICE_${tier}_IN`),
    envNum(`PRICE_${tier}_OUT`),
  );
  await getStore().insert("llmUsage", {
    id: newId("u_"),
    at: new Date().toISOString(),
    purpose: req.purpose,
    tier,
    model: model || "(문장 틀)",
    inputTokens,
    outputTokens,
    costUsd: cost,
    fallback,
    note,
  });
}

export async function callLLM(req: LLMRequest): Promise<LLMResult> {
  // 1) 지시문 파일 읽기(## system / ## user 절 없으면 여기서 오류)
  const prompt = loadPrompt(req.prompt, req.vars);
  // 2) 개인정보 필터 — 연락처는 AI에게 보내지 않음
  const user = redactPII(prompt.user).text;
  const system = redactPII(prompt.system).text;

  // 3) 예산 확인
  const store = getStore();
  const rule = await getBudgetRule();
  const decision = decideTier(req.tier, monthSpend(await store.list("llmUsage")), rule);

  const useFallback = async (tier: Tier, note: string): Promise<LLMResult> => {
    await record(req, tier, "", 0, 0, true, note);
    return { text: req.fallback(), usedFallback: true, tier, note, stopReason: null };
  };

  if (decision.action === "stop") {
    return useFallback(req.tier, "이번 달 예산 상한 도달 — AI 호출 정지");
  }
  const tier = decision.tier;
  const downgradeNote = decision.downgraded ? `예산 80% 넘음 — ${req.tier}→${tier}로 낮춤` : null;

  const model = process.env[`MODEL_${tier}`];
  if (!process.env.ANTHROPIC_API_KEY || !model) {
    return useFallback(tier, "API 키 또는 모델 ID 미설정 — 문장 틀 사용");
  }

  // 4) 호출 — 본문 상한과 "생각" 몫을 따로 잡고, 길이 한도에서 끊기면 이어 쓰기
  // TODO [확인 필요]: 사용하는 모델이 thinking {type:"enabled"} 대신 "adaptive"만 받는지 공식 문서에서 확인
  const bodyMax = req.maxOutputTokens ?? 1024;
  const thinkingBudget = envNum("LLM_THINKING_BUDGET");
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: user }];
  let text = "";
  let inTok = 0;
  let outTok = 0;
  let stopReason: string | null = null;

  try {
    for (let round = 0; round <= MAX_CONTINUATIONS; round++) {
      const res = await client.messages.create({
        model,
        system,
        messages,
        max_tokens: bodyMax + (thinkingBudget > 0 ? thinkingBudget : 0),
        ...(thinkingBudget > 0
          ? { thinking: { type: "enabled" as const, budget_tokens: thinkingBudget } }
          : {}),
      });
      inTok += res.usage.input_tokens;
      outTok += res.usage.output_tokens;
      stopReason = res.stop_reason;
      const part = res.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      text += part;
      if (res.stop_reason !== "max_tokens") break;
      // 길이 한도에서 끊김 → 이어 쓰기 요청
      messages.push({ role: "assistant", content: part || "(이어짐)" });
      messages.push({ role: "user", content: "끊긴 곳에서 바로 이어서 써 주세요. 앞부분을 반복하지 마세요." });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.name : "알 수 없는 오류";
    // 오류 문구에 키가 섞이지 않도록 이름만 기록
    await record(req, tier, model, inTok, outTok, true, `호출 오류(${msg}) — 문장 틀 사용`);
    return { text: req.fallback(), usedFallback: true, tier, note: "AI 호출 오류 — 문장 틀 사용", stopReason };
  }

  const truncated = stopReason === "max_tokens";
  const note = [downgradeNote, truncated ? "이어 쓰기 횟수를 넘겨 끝이 잘렸을 수 있음" : null]
    .filter(Boolean)
    .join(" · ") || null;
  await record(req, tier, model, inTok, outTok, false, note);
  if (!text.trim()) return useFallback(tier, "빈 응답 — 문장 틀 사용");
  return { text, usedFallback: false, tier, note, stopReason };
}
