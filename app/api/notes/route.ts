import { getStore } from "@/lib/data";
import { body, handle, ok } from "@/lib/http";
import { createNote } from "@/lib/notes";
import type { Note } from "@/lib/types";

export async function GET() {
  return handle(async () => {
    const store = getStore();
    const [notes, clusters] = await Promise.all([store.list("notes"), store.list("clusters")]);
    notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return ok({
      notes: notes.filter((n) => n.status === "active"),
      trash: notes.filter((n) => n.status === "trashed").map((n) => ({ id: n.id, title: n.title })),
      clusters: clusters.filter((c) => c.noteIds.length > 0),
    });
  });
}

export async function POST(req: Request) {
  return handle(async () => ok(await createNote(await body<Partial<Note>>(req)), { status: 201 }));
}
