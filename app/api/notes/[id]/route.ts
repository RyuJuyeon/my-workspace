import { body, fail, handle, ok } from "@/lib/http";
import { updateNote } from "@/lib/notes";
import type { Note } from "@/lib/types";

export async function PATCH(req: Request, ctx: RouteContext<"/api/notes/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const n = await updateNote(id, await body<Partial<Note>>(req));
    return n ? ok(n) : fail("노트를 찾지 못했습니다.", 404);
  });
}
