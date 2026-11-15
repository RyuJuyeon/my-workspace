import { audit, getStore } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { getAreaCodes } from "@/lib/settings";
import { invalidateToday } from "@/lib/today";
import type { Task } from "@/lib/types";

// 완료/완료 취소, 제목·영역·마감·중요도 고치기 — 되돌릴 수 있는 일이라 승인 없이 반영하고 기록합니다.
export async function PATCH(req: Request, ctx: RouteContext<"/api/tasks/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const b = await body<{ done?: boolean; title?: string; area?: string; due?: string | null; priority?: number }>(req);
    const store = getStore();
    const t = await store.get("tasks", id);
    if (!t || t.status === "trashed") return fail("할 일을 찾지 못했습니다.", 404);

    const patch: Partial<Task> = {};
    const changes: string[] = [];
    if (typeof b.done === "boolean") {
      patch.status = b.done ? "done" : "todo";
      patch.completedAt = b.done ? new Date().toISOString() : null;
      changes.push(b.done ? "완료" : "완료 취소");
    }
    if (b.title !== undefined) {
      const title = b.title.trim().slice(0, 120);
      if (!title) return fail("제목을 비울 수 없습니다.");
      if (title !== t.title) (patch.title = title), changes.push("제목");
    }
    if (b.area !== undefined) {
      if (!(await getAreaCodes()).has(b.area)) return fail("없는 영역입니다.");
      if (b.area !== t.area) (patch.area = b.area), changes.push("영역");
    }
    if (b.due !== undefined) {
      const due = b.due && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
      if (due !== t.due) (patch.due = due), (patch.type = due ? "deadline" : "task"), changes.push(due ? `마감 ${due}` : "마감 없앰");
    }
    if (b.priority !== undefined) {
      const p = b.priority === 1 || b.priority === 3 ? b.priority : 2;
      if (p !== t.priority) (patch.priority = p), changes.push(p === 1 ? "중요" : "보통");
    }
    if (!changes.length) return ok(t);
    const updated = await store.update("tasks", id, patch);
    await audit("사람", typeof b.done === "boolean" && changes.length === 1 ? (b.done ? "과업 완료" : "완료 취소") : "할 일 고치기", t.title, changes.join(", "));
    invalidateToday();
    return ok(updated);
  });
}
