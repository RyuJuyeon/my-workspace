import { createApproval } from "@/lib/approval";
import { getStore } from "@/lib/data";
import { fail, handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";

// 일정 지우기도 바로 하지 않고 승인함(A등급)을 거쳐 휴지통으로
export async function POST(_req: Request, ctx: RouteContext<"/api/events/[id]/trash">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const e = await getStore().get("events", id);
    if (!e || e.status === "trashed") return fail("일정을 찾지 못했습니다.", 404);
    if (e.source === "google") return fail("구글 캘린더 일정은 구글 캘린더에서 지워 주세요.", 409);
    const a = await createApproval({
      kind: "move_to_trash",
      title: `휴지통 이동(일정): ${e.title}`,
      reason: "사람이 일정 휴지통 이동을 요청함. 복원할 수 있습니다.",
      payload: { collection: "events", targetId: e.id, targetTitle: e.title },
    });
    invalidateToday();
    return ok(a, { status: 201 });
  });
}
