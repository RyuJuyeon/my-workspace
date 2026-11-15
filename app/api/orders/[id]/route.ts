import { audit, getStore } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { newOrder, submitOrder } from "@/lib/team/pipeline";

export async function GET(_req: Request, ctx: RouteContext<"/api/orders/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const o = await getStore().get("orders", id);
    return o ? ok(o) : fail("지시를 찾지 못했습니다.", 404);
  });
}

// 보고 화면의 세 갈래: 마무리 · 수정(다음 판) · 추가 진행(새 지시로 이어서)
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const b = await body<{ action?: "finalize" | "revise" | "continue"; note?: string }>(req);
    const store = getStore();
    const o = await store.get("orders", id);
    if (!o) return fail("지시를 찾지 못했습니다.", 404);
    if (o.status !== "reported" && o.status !== "error") return fail("보고가 도착한 뒤에 고를 수 있습니다.", 409);
    const note = (b.note ?? "").trim();
    if (b.action === "finalize") {
      await store.update("orders", id, { status: "finalized", updatedAt: new Date().toISOString() });
      await audit("사람", "업무 마무리", o.title, `${o.revision}판 확정`);
      return ok({ ok: true });
    }
    if (b.action === "revise") {
      if (!note) return fail("무엇을 고칠지 적어 주세요.");
      await store.update("orders", id, { status: "finalized" });
      const next = await submitOrder(newOrder(o.instruction, { parent: o, feedback: note }));
      return ok({ id: next.id });
    }
    if (b.action === "continue") {
      if (!note) return fail("이어서 할 일을 적어 주세요.");
      const next = await submitOrder(newOrder(note, { continueFrom: o }));
      return ok({ id: next.id });
    }
    return fail("동작이 올바르지 않습니다.");
  });
}
