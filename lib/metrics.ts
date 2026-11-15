// 오늘의 성과 — 숫자는 코드가 계산합니다 (절대 규칙 6). 모두 순수 함수입니다.
import type { Approval, AuditEntry, Message, Task } from "@/lib/types";
import { addDays, kstDate } from "@/lib/time";

const live = (t: Task) => t.status !== "trashed";
const completedOn = (t: Task, date: string) => Boolean(t.completedAt && kstDate(t.completedAt) === date);

/** 오늘 계획 과업: 오늘로 잡았거나 오늘 마감이거나 오늘 끝낸 과업 */
export function plannedToday(tasks: Task[], today: string): Task[] {
  return tasks.filter(
    (t) => live(t) && t.status !== "held" && (t.plannedFor === today || t.due === today || completedOn(t, today)),
  );
}

export function overdueTasks(tasks: Task[], today: string): Task[] {
  return tasks.filter((t) => t.status === "todo" && t.due !== null && t.due < today);
}

/** 마감 임박: 오늘~N일 뒤 마감(기본 2일) */
export function dueSoonTasks(tasks: Task[], today: string, days = 2): Task[] {
  const until = addDays(today, days);
  return tasks.filter((t) => t.status === "todo" && t.due !== null && t.due >= today && t.due <= until);
}

export function visible(hiddenUntil: string | null, today: string): boolean {
  return !hiddenUntil || hiddenUntil <= today;
}

export function needsReplyMessages(messages: Message[], today: string): Message[] {
  return messages.filter((m) => m.status === "open" && m.needsReply && visible(m.hiddenUntil, today));
}

export interface TodayMetrics {
  planned: number;
  done: number;
  executionRate: number; // 0~100 정수(%)
  processed: number; // 오늘 처리 건수: 완료 과업 + 사람이 결정한 승인 건
  overdue: number;
  dueSoon: number;
  needsReply: number;
  pendingApprovals: number;
}

export function executionRate(done: number, planned: number): number {
  if (planned <= 0) return 0;
  return Math.round((done / planned) * 100);
}

export function computeMetrics(
  input: { tasks: Task[]; messages: Message[]; approvals: Approval[]; audit?: AuditEntry[] },
  today: string,
): TodayMetrics {
  const planned = plannedToday(input.tasks, today);
  const done = planned.filter((t) => t.status === "done").length;
  const doneAny = input.tasks.filter((t) => live(t) && t.status === "done" && completedOn(t, today)).length;
  const decided = input.approvals.filter(
    (a) => a.decidedAt && kstDate(a.decidedAt) === today && a.status !== "pending",
  ).length;
  return {
    planned: planned.length,
    done,
    executionRate: executionRate(done, planned.length),
    processed: doneAny + decided,
    overdue: overdueTasks(input.tasks, today).length,
    dueSoon: dueSoonTasks(input.tasks, today).length,
    needsReply: needsReplyMessages(input.messages, today).length,
    pendingApprovals: input.approvals.filter((a) => a.status === "pending").length,
  };
}

export interface AreaStat {
  code: string;
  open: number;
  done: number;
  progress: number; // %
}

export function areaStats(tasks: Task[], areaCodes: string[]): AreaStat[] {
  return areaCodes.map((code) => {
    const mine = tasks.filter((t) => t.area === code && (t.status === "todo" || t.status === "done"));
    const done = mine.filter((t) => t.status === "done").length;
    return { code, open: mine.length - done, done, progress: executionRate(done, mine.length) };
  });
}
