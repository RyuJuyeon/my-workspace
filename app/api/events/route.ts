import { audit, getStore, newId } from "@/lib/data";
import { cleanEventInput, type EventInput } from "@/lib/events";
import { body, fail, handle, ok } from "@/lib/http";
import { getAreaCodes } from "@/lib/settings";
import { invalidateToday } from "@/lib/today";

// 일정 직접 추가 — 내 앱 안의 기록이라 승인 없이 반영(구글 캘린더로 보내는 건 승인함의 '일정 확정'만)
export async function POST(req: Request) {
  return handle(async () => {
    const c = cleanEventInput(await body<EventInput>(req), await getAreaCodes());
    if ("error" in c) return fail(c.error);
    const ev = { id: newId("e_"), ...c, source: "manual" as const, status: "confirmed" as const, hiddenUntil: null };
    await getStore().insert("events", ev);
    await audit("사람", "일정 추가", ev.title, "추가함");
    invalidateToday();
    return ok(ev, { status: 201 });
  });
}
