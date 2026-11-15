import { handle, ok } from "@/lib/http";
import { callLLM } from "@/lib/llm";
import { getTodayState } from "@/lib/today";

// 숫자는 코드가 이미 계산했고(metrics), AI는 그 숫자로 서술만 합니다.
export async function POST() {
  return handle(async () => {
    const s = await getTodayState();
    const m = s.metrics;
    const vars = {
      date: `${s.date}(${s.weekday})`,
      planned: m.planned,
      done: m.done,
      rate: m.executionRate,
      needsReply: m.needsReply,
      pendingApprovals: m.pendingApprovals,
      overdue: m.overdue,
    };
    const r = await callLLM({
      purpose: "today-narrative",
      tier: "FAST",
      prompt: "today-narrative",
      vars,
      maxOutputTokens: 300,
      fallback: () =>
        `오늘 계획한 ${m.planned}건 중 ${m.done}건을 끝내 실행률은 ${m.executionRate}%입니다. ` +
        (m.overdue > 0 ? `밀린 일 ${m.overdue}건은 내일 아침에 먼저 보세요. ` : "") +
        (m.pendingApprovals > 0 ? `승인함에 ${m.pendingApprovals}건이 기다리고 있습니다.` : "승인함은 비어 있습니다."),
    });
    return ok(r);
  });
}
