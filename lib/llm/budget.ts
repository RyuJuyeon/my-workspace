// 예산 상한 — 순수 함수. 80%에서 한 등급 낮추고, 100%에서 멈춥니다.
import type { LlmUsage, Tier } from "@/lib/types";
import { kstMonth } from "@/lib/time";

export const TIERS: Tier[] = ["FAST", "MAIN", "DEEP"];

export interface BudgetRule {
  monthlyBudgetUsd: number;
  downgradeAt: number; // 0.8
  stopAt: number; // 1.0
}

export type TierDecision =
  | { action: "call"; tier: Tier; downgraded: boolean; ratio: number }
  | { action: "stop"; ratio: number };

export function decideTier(requested: Tier, spentUsd: number, rule: BudgetRule): TierDecision {
  const ratio = rule.monthlyBudgetUsd > 0 ? spentUsd / rule.monthlyBudgetUsd : 1;
  if (ratio >= rule.stopAt) return { action: "stop", ratio };
  if (ratio >= rule.downgradeAt) {
    const idx = TIERS.indexOf(requested);
    const tier = TIERS[Math.max(0, idx - 1)];
    return { action: "call", tier, downgraded: tier !== requested, ratio };
  }
  return { action: "call", tier: requested, downgraded: false, ratio };
}

/** 이번 달(한국 기준) 누적 비용 */
export function monthSpend(usage: LlmUsage[], now: Date = new Date()): number {
  const m = kstMonth(now);
  return usage.filter((u) => kstMonth(u.at) === m).reduce((s, u) => s + u.costUsd, 0);
}

/** 토큰 → 비용(USD). 가격은 100만 토큰당 USD(환경변수). 비어 있으면 0. */
export function costUsd(
  inputTokens: number,
  outputTokens: number,
  priceInPerM: number,
  priceOutPerM: number,
): number {
  return (inputTokens * priceInPerM + outputTokens * priceOutPerM) / 1_000_000;
}

export interface UsageSummary {
  month: string;
  totalUsd: number;
  calls: number;
  fallbackCalls: number;
  byDay: { date: string; usd: number; calls: number }[];
  byPurpose: { purpose: string; usd: number; calls: number; share: number }[];
}

/** 설정 화면용 집계 — 숫자는 코드가 셉니다. */
export function summarizeUsage(usage: LlmUsage[], now: Date = new Date()): UsageSummary {
  const month = kstMonth(now);
  const rows = usage.filter((u) => kstMonth(u.at) === month);
  const totalUsd = rows.reduce((s, u) => s + u.costUsd, 0);
  const dayMap = new Map<string, { usd: number; calls: number }>();
  const purposeMap = new Map<string, { usd: number; calls: number }>();
  for (const u of rows) {
    const day = new Date(new Date(u.at).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
    const d = dayMap.get(day) ?? { usd: 0, calls: 0 };
    d.usd += u.costUsd;
    d.calls += 1;
    dayMap.set(day, d);
    const p = purposeMap.get(u.purpose) ?? { usd: 0, calls: 0 };
    p.usd += u.costUsd;
    p.calls += 1;
    purposeMap.set(u.purpose, p);
  }
  const totalCalls = rows.length;
  return {
    month,
    totalUsd,
    calls: totalCalls,
    fallbackCalls: rows.filter((u) => u.fallback).length,
    byDay: [...dayMap.entries()].sort().map(([date, v]) => ({ date, ...v })),
    byPurpose: [...purposeMap.entries()]
      .map(([purpose, v]) => ({
        purpose,
        ...v,
        // 비용이 0이면(키 없음·가격 미입력) 호출 수 기준 비중
        share: totalUsd > 0 ? v.usd / totalUsd : totalCalls > 0 ? v.calls / totalCalls : 0,
      }))
      .sort((a, b) => b.share - a.share),
  };
}
