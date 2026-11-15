import { createApproval } from "@/lib/approval";
import { getStore } from "@/lib/data";
import { fail, handle, ok } from "@/lib/http";

// 노트 삭제도 바로 하지 않고 승인함(A등급 — 일괄 승인 가능)을 거쳐 휴지통으로 옮깁니다.
export async function POST(_req: Request, ctx: RouteContext<"/api/notes/[id]/trash">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const n = await getStore().get("notes", id);
    if (!n || n.status !== "active") return fail("노트를 찾지 못했습니다.", 404);
    const a = await createApproval({
      kind: "move_to_trash",
      title: `휴지통 이동(노트): ${n.title}`,
      reason: "사람이 노트 휴지통 이동을 요청함. 복원할 수 있습니다.",
      payload: { collection: "notes", targetId: n.id, targetTitle: n.title },
    });
    return ok(a, { status: 201 });
  });
}
