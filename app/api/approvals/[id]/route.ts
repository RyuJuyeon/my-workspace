import { acknowledge, approve, cancel, editPending, reject, runDue } from "@/lib/approval";
import { body, fail, handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";
import type { ApprovalPayload } from "@/lib/types";

type Action = "approve" | "reject" | "cancel" | "acknowledge" | "edit";

export async function POST(req: Request, ctx: RouteContext<"/api/approvals/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const b = await body<{ action?: Action; payload?: ApprovalPayload }>(req);
    switch (b.action) {
      case "edit":
        if (!b.payload) return fail("고칠 내용이 없습니다.");
        await editPending(id, b.payload);
        break;
      case "approve":
        await approve(id);
        await runDue(); // 메일이 아니면 바로 실행 관문으로(메일은 30초 뒤)
        break;
      case "reject":
        await reject(id);
        break;
      case "cancel":
        await cancel(id);
        break;
      case "acknowledge":
        await acknowledge(id);
        break;
      default:
        return fail("동작이 올바르지 않습니다.");
    }
    invalidateToday();
    return ok({ ok: true });
  });
}
