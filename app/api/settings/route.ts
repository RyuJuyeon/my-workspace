import { audit, getStore } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { getBudgetRule, llmReadiness } from "@/lib/llm";
import { monthSpend, summarizeUsage } from "@/lib/llm/budget";

export async function GET() {
  return handle(async () => {
    const store = getStore();
    const usage = await store.list("llmUsage");
    const rule = await getBudgetRule();
    const spent = monthSpend(usage);
    return ok({
      mode: store.mode,
      readiness: llmReadiness(), // 값은 보내지 않고 "있음/없음"만
      rule,
      spent,
      ratio: rule.monthlyBudgetUsd > 0 ? spent / rule.monthlyBudgetUsd : 0,
      usage: summarizeUsage(usage),
      recent: usage.slice(-10).reverse(),
    });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ monthlyBudgetUsd?: number }>(req);
    const v = Number(b.monthlyBudgetUsd);
    if (!Number.isFinite(v) || v < 0 || v > 10_000) return fail("예산은 0~10000 사이 숫자로 입력하세요.");
    const store = getStore();
    const existing = await store.get("settings", "settings");
    if (existing) await store.update("settings", "settings", { monthlyBudgetUsd: v });
    else await store.insert("settings", { id: "settings", monthlyBudgetUsd: v });
    await audit("사람", "월 예산 변경", "AI 예산", `${v} USD`);
    return ok({ ok: true });
  });
}
