import { getStore } from "@/lib/data";
import { handle, ok } from "@/lib/http";

export async function GET() {
  return handle(async () => {
    const log = await getStore().list("audit");
    return ok(log.slice(-100).reverse());
  });
}
