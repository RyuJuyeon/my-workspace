import { audit, getStore } from "@/lib/data";
import { cleanEventInput, type EventInput } from "@/lib/events";
import { body, fail, handle, ok } from "@/lib/http";
import { getAreaCodes } from "@/lib/settings";
import { invalidateToday } from "@/lib/today";

export async function PATCH(req: Request, ctx: RouteContext<"/api/events/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const store = getStore();
    const e = await store.get("events", id);
    if (!e || e.status === "trashed") return fail("일정을 찾지 못했습니다.", 404);
    if (e.source === "google") return fail("구글 캘린더 일정은 구글 캘린더에서 고쳐 주세요. 다음 수집 때 반영됩니다.", 409);
    const c = cleanEventInput(await body<EventInput>(req), await getAreaCodes());
    if ("error" in c) return fail(c.error);
    const updated = await store.update("events", id, c);
    await audit("사람", "일정 고치기", c.title, "반영함");
    invalidateToday();
    return ok(updated);
  });
}
