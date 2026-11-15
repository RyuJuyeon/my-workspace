import { audit, getStore, newId } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";

// 휴지통에서 복원 — 되돌리는 일이라 승인 없이 반영하고 기록합니다.
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ id?: string; collection?: "tasks" | "notes" | "events" }>(req);
    const store = getStore();
    const col = b.collection === "notes" ? "notes" : b.collection === "events" ? "events" : "tasks";
    const t = b.id ? await store.get(col, b.id) : null;
    if (!t || t.status !== "trashed") return fail("휴지통에서 찾지 못했습니다.", 404);
    if (col === "notes") await store.update("notes", t.id, { status: "active" });
    else if (col === "events") await store.update("events", t.id, { status: "confirmed" });
    else await store.update("tasks", t.id, { status: "todo" });
    await store.insert("fileRecords", {
      id: newId("f_"),
      action: "restore",
      collection: col,
      targetId: t.id,
      targetTitle: t.title,
      at: new Date().toISOString(),
    });
    await audit("사람", "휴지통에서 복원", t.title, "복원함");
    invalidateToday();
    return ok({ ok: true });
  });
}
