import { defer, type DeferAction, type DeferKind } from "@/lib/defer";
import { body, fail, handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ kind?: DeferKind; id?: string; action?: "extend" | "hold" | "unhold"; days?: number }>(req);
    if (!b.id || !b.kind || !["task", "message", "event"].includes(b.kind)) return fail("대상이 올바르지 않습니다.");
    let action: DeferAction;
    if (b.action === "extend" && (b.days === 1 || b.days === 3 || b.days === 7)) action = { type: "extend", days: b.days };
    else if (b.action === "hold") action = { type: "hold" };
    else if (b.action === "unhold") action = { type: "unhold" };
    else return fail("동작이 올바르지 않습니다.");
    const result = await defer(b.kind, b.id, action);
    invalidateToday();
    return ok({ result });
  });
}
