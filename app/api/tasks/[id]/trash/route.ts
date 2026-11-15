import { createApproval } from "@/lib/approval";
import { getStore } from "@/lib/data";
import { fail, handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";

// 휴지통 이동은 바로 하지 않고 승인 요청으로 만듭니다(절대 규칙 1·2).
export async function POST(_req: Request, ctx: RouteContext<"/api/tasks/[id]/trash">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const t = await getStore().get("tasks", id);
    if (!t || t.status === "trashed") return fail("과업을 찾지 못했습니다.", 404);
    const a = await createApproval({
      kind: "move_to_trash",
      title: `휴지통 이동: ${t.title}`,
      reason: "사람이 휴지통 이동을 요청함. 영구 삭제가 아니며 복원할 수 있습니다.",
      payload: { collection: "tasks", targetId: t.id, targetTitle: t.title },
    });
    invalidateToday();
    return ok(a, { status: 201 });
  });
}
