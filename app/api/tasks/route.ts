import { audit, getStore, newId } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { getAreas } from "@/lib/settings";
import { kstDate } from "@/lib/time";
import { invalidateToday } from "@/lib/today";
import type { Task } from "@/lib/types";

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ title?: string; area?: string; due?: string; priority?: number }>(req);
    const title = (b.title ?? "").trim();
    if (!title) return fail("제목을 입력하세요.");
    const areas = await getAreas();
    const area = areas.some((a) => a.code === b.area) ? (b.area as string) : areas[0].code;
    const due = b.due && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
    const task: Task = {
      id: newId("t_"),
      area,
      title: title.slice(0, 120),
      type: due ? "deadline" : "task",
      status: "todo",
      priority: b.priority === 1 || b.priority === 3 ? b.priority : 2,
      due,
      plannedFor: kstDate(),
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    await getStore().insert("tasks", task);
    await audit("사람", "과업 추가", task.title, "추가함");
    invalidateToday();
    return ok(task, { status: 201 });
  });
}
