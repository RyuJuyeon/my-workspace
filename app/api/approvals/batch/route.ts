import { approveBatch, runDue } from "@/lib/approval";
import { body, handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";

// A등급만 일괄 승인됩니다. 다른 등급은 건너뜁니다.
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ ids?: string[] }>(req);
    const r = await approveBatch(Array.isArray(b.ids) ? b.ids : []);
    await runDue();
    invalidateToday();
    return ok(r);
  });
}
