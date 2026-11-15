import { getStore } from "@/lib/data";
import { ok } from "@/lib/http";

export async function GET() {
  return ok({ ok: true, mode: getStore().mode, at: new Date().toISOString() });
}
