import { getStore } from "@/lib/data";
import { handle, ok } from "@/lib/http";

export async function GET() {
  return handle(async () => {
    const store = getStore();
    const [approvals, tasks, notes, events, records, drafts] = await Promise.all([
      store.list("approvals"),
      store.list("tasks"),
      store.list("notes"),
      store.list("events"),
      store.list("fileRecords"),
      store.list("drafts"),
    ]);
    approvals.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return ok({
      approvals,
      trash: [
        ...tasks.filter((t) => t.status === "trashed").map((t) => ({ id: t.id, title: t.title, collection: "tasks" })),
        ...notes.filter((n) => n.status === "trashed").map((n) => ({ id: n.id, title: `노트: ${n.title}`, collection: "notes" })),
        ...events.filter((e) => e.status === "trashed").map((e) => ({ id: e.id, title: `일정: ${e.title}`, collection: "events" })),
      ],
      fileRecords: records.slice(-30).reverse(),
      drafts: drafts.slice(-10).reverse(),
      serverNow: new Date().toISOString(),
    });
  });
}
