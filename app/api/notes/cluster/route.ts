import { body, handle, ok } from "@/lib/http";
import { clusterNotes } from "@/lib/notes";

// apply=false → 미리 보기, apply=true → 적용
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ apply?: boolean }>(req);
    return ok(await clusterNotes(Boolean(b.apply)));
  });
}
