import { getStore } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { newOrder, submitOrder } from "@/lib/team/pipeline";

export async function GET() {
  return handle(async () => {
    const orders = await getStore().list("orders");
    orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return ok(orders.slice(0, 50));
  });
}

// 머리글 명령창에서 한 줄 지시 → 바로 "접수됨"
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ instruction?: string }>(req);
    const text = (b.instruction ?? "").trim();
    if (text.length < 2) return fail("지시를 입력하세요.");
    const o = await submitOrder(newOrder(text));
    return ok({ id: o.id, status: "접수됨", title: o.title }, { status: 201 });
  });
}
