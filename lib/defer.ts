// 연장·보류 — 순서 조정일 뿐이므로 승인 없이 바로 반영하되 감사 로그에 남깁니다(4-B).
// 메일 발송·결재 같은 실행은 여기서 하지 않습니다.
import { audit, getStore } from "@/lib/data";
import { addDays, kstDate } from "@/lib/time";

export type DeferKind = "task" | "message" | "event";
export type DeferAction = { type: "extend"; days: 1 | 3 | 7 } | { type: "hold" } | { type: "unhold" };

export async function defer(kind: DeferKind, id: string, action: DeferAction): Promise<string> {
  const store = getStore();
  const today = kstDate();

  if (kind === "task") {
    const t = await store.get("tasks", id);
    if (!t) throw new Error("과업 없음");
    if (action.type === "extend") {
      const due = addDays(t.due && t.due > today ? t.due : today, action.days);
      await store.update("tasks", id, {
        due: t.due ? due : null,
        plannedFor: addDays(today, action.days),
      });
      await audit("사람", `연장 +${action.days}일`, t.title, t.due ? `마감 ${t.due} → ${due}` : "계획일 이동");
      return "연장함";
    }
    await store.update("tasks", id, { status: action.type === "hold" ? "held" : "todo" });
    await audit("사람", action.type === "hold" ? "보류" : "보류 해제", t.title, "반영함");
    return action.type === "hold" ? "보류함" : "되살림";
  }

  if (kind === "message") {
    const m = await store.get("messages", id);
    if (!m) throw new Error("메시지 없음");
    if (action.type === "extend") {
      await store.update("messages", id, { hiddenUntil: addDays(today, action.days) });
      await audit("사람", `연장 +${action.days}일`, m.subject, "그때까지 숨김");
      return "연장함";
    }
    await store.update("messages", id, { status: action.type === "hold" ? "held" : "open" });
    await audit("사람", action.type === "hold" ? "보류" : "보류 해제", m.subject, "반영함");
    return action.type === "hold" ? "보류함" : "되살림";
  }

  const e = await store.get("events", id);
  if (!e) throw new Error("일정 없음");
  const until = action.type === "extend" ? addDays(today, action.days) : action.type === "hold" ? "9999-12-31" : null;
  await store.update("events", id, { hiddenUntil: until });
  await audit("사람", action.type === "extend" ? `연장 +${action.days}일` : action.type === "hold" ? "보류" : "보류 해제", e.title, "목록에서 숨김(일정 자체는 그대로)");
  return "반영함";
}
