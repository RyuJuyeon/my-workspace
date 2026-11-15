// 오늘 화면 전체 상태를 한 번에 만드는 집계. 60초 동안 재사용하고, 무언가 바뀌면 바로 무효화합니다.
import { getStore } from "@/lib/data";
import { llmReadiness } from "@/lib/llm";
import {
  areaStats,
  computeMetrics,
  dueSoonTasks,
  needsReplyMessages,
  overdueTasks,
  visible,
  type AreaStat,
  type TodayMetrics,
} from "@/lib/metrics";
import { DEFAULT_AREAS, DEFAULT_BLOCKS, getAreas, getDayBlocks } from "@/lib/settings";
import { addDays, kstDate, kstTime, kstWeekday } from "@/lib/time";
import type { Approval, Area, CalendarEvent, DayBlock, Grade, Message, Task } from "@/lib/types";

export type InboxKind = "reply" | "approval" | "event" | "task";

export interface InboxItem {
  key: string;
  kind: InboxKind;
  id: string;
  title: string;
  sub: string;
  area: string;
  badge: string | null;
  grade?: Grade;
  canDraft?: boolean;
}

export interface TodayState {
  generatedAt: string;
  mode: string;
  date: string;
  weekday: string;
  now: string; // HH:MM
  greeting: string;
  areas: Area[];
  metrics: TodayMetrics;
  inbox: InboxItem[];
  held: InboxItem[];
  todayTasks: Task[];
  /** 업무함에 보이는 할 일(고치기용) */
  inboxTasks: Task[];
  schedule: {
    blocks: { code: string; name: string; start: string; end: string }[];
    events: { id: string; title: string; area: string; start: string; end: string; date: string; source: string }[];
    doneTasks: { id: string; title: string; area: string; at: string }[];
  };
  areaBoard: (AreaStat & { name: string; color: string })[];
  hub: {
    messagesByChannel: { channel: string; count: number }[];
    approvalsByGrade: { grade: Grade; count: number }[];
    upcoming: { id: string; title: string; date: string; time: string; end: string; area: string; source: string }[];
  };
  ai: { ready: boolean };
}

const CHANNEL_NAME: Record<Message["channel"], string> = {
  mail: "메일",
  kakao: "카카오톡",
  sms: "문자",
  call: "부재중 전화",
  groupware: "그룹웨어",
};

function greetingFor(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  if (h < 5) return "늦은 시간까지 수고하십니다";
  if (h < 11) return "좋은 아침입니다";
  if (h < 17) return "오후도 힘내세요";
  return "오늘 하루 수고하셨습니다";
}

export function buildTodayState(
  data: { tasks: Task[]; events: CalendarEvent[]; messages: Message[]; approvals: Approval[] },
  now: Date,
  mode: string,
  areas: Area[] = DEFAULT_AREAS,
  blocks: DayBlock[] = DEFAULT_BLOCKS,
): TodayState {
  const today = kstDate(now);
  const nowHm = kstTime(now);
  const metrics = computeMetrics(data, today);

  const todaysEvents = data.events
    .filter((e) => e.status !== "trashed" && kstDate(e.start) === today)
    .sort((a, b) => a.start.localeCompare(b.start));

  const inbox: InboxItem[] = [];
  for (const m of needsReplyMessages(data.messages, today)) {
    inbox.push({
      key: `m:${m.id}`,
      kind: "reply",
      id: m.id,
      title: m.subject,
      sub: `${CHANNEL_NAME[m.channel]} · ${m.fromName} — ${m.summary}`,
      area: m.area,
      badge: "답장 필요",
      canDraft: m.channel === "mail" && !m.sensitive,
    });
  }
  for (const a of data.approvals.filter((x) => x.status === "pending")) {
    inbox.push({
      key: `a:${a.id}`,
      kind: "approval",
      id: a.id,
      title: a.title,
      sub: a.reason,
      area: "",
      badge: `${a.grade}등급`,
      grade: a.grade,
    });
  }
  for (const e of todaysEvents.filter((e) => e.end > now.toISOString() && visible(e.hiddenUntil, today))) {
    inbox.push({
      key: `e:${e.id}`,
      kind: "event",
      id: e.id,
      title: e.title,
      sub: `${kstTime(e.start)}–${kstTime(e.end)}`,
      area: e.area,
      badge: "남은 일정",
    });
  }
  const urgent = new Map<string, Task>();
  for (const t of [...overdueTasks(data.tasks, today), ...dueSoonTasks(data.tasks, today)]) urgent.set(t.id, t);
  for (const t of urgent.values()) {
    inbox.push({
      key: `t:${t.id}`,
      kind: "task",
      id: t.id,
      title: t.title,
      sub: t.due ? `마감 ${t.due}` : "",
      area: t.area,
      badge: t.due && t.due < today ? "밀린 일" : "마감 임박",
    });
  }

  const held: InboxItem[] = [
    ...data.tasks
      .filter((t) => t.status === "held")
      .map((t) => ({ key: `t:${t.id}`, kind: "task" as const, id: t.id, title: t.title, sub: "보류한 과업", area: t.area, badge: "보류" })),
    ...data.messages
      .filter((m) => m.status === "held")
      .map((m) => ({ key: `m:${m.id}`, kind: "reply" as const, id: m.id, title: m.subject, sub: "보류한 메시지", area: m.area, badge: "보류" })),
  ];

  const todayTasks = data.tasks
    .filter((t) => (t.status === "todo" || t.status === "done") && (t.plannedFor === today || t.due === today ||
      (t.completedAt && kstDate(t.completedAt) === today) || (t.status === "todo" && t.due !== null && t.due < today)))
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.priority - b.priority);

  const stats = areaStats(data.tasks, areas.map((a) => a.code));
  const channelCounts = new Map<string, number>();
  for (const m of data.messages.filter((m) => m.status === "open" && visible(m.hiddenUntil, today))) {
    channelCounts.set(CHANNEL_NAME[m.channel], (channelCounts.get(CHANNEL_NAME[m.channel]) ?? 0) + 1);
  }

  return {
    generatedAt: now.toISOString(),
    mode,
    date: today,
    weekday: kstWeekday(today),
    now: nowHm,
    greeting: greetingFor(nowHm),
    areas,
    metrics,
    inbox,
    held,
    todayTasks,
    inboxTasks: [...urgent.values()],
    schedule: {
      blocks,
      events: todaysEvents.map((e) => ({ id: e.id, title: e.title, area: e.area, start: kstTime(e.start), end: kstTime(e.end), date: today, source: e.source })),
      doneTasks: data.tasks
        .filter((t) => t.status === "done" && t.completedAt && kstDate(t.completedAt) === today)
        .map((t) => ({ id: t.id, title: t.title, area: t.area, at: kstTime(t.completedAt as string) })),
    },
    areaBoard: stats.map((s) => {
      const a = areas.find((x) => x.code === s.code) as Area;
      return { ...s, name: a.name, color: a.color };
    }),
    hub: {
      messagesByChannel: [...channelCounts.entries()].map(([channel, count]) => ({ channel, count })),
      approvalsByGrade: (["A", "B", "C"] as Grade[]).map((grade) => ({
        grade,
        count: data.approvals.filter((a) => a.status === "pending" && a.grade === grade).length,
      })),
      upcoming: data.events
        .filter((e) => e.status !== "trashed" && kstDate(e.start) > today && kstDate(e.start) <= addDays(today, 7))
        .sort((a, b) => a.start.localeCompare(b.start))
        .slice(0, 5)
        .map((e) => ({ id: e.id, title: e.title, date: kstDate(e.start), time: kstTime(e.start), end: kstTime(e.end), area: e.area, source: e.source })),
    },
    ai: { ready: llmReadiness().hasKey },
  };
}

const CACHE_MS = 60_000;
const g = globalThis as unknown as { __todayCache?: { at: number; state: TodayState } };

export async function getTodayState(): Promise<TodayState> {
  const nowMs = Date.now();
  if (g.__todayCache && nowMs - g.__todayCache.at < CACHE_MS) return g.__todayCache.state;
  const store = getStore();
  const [tasks, events, messages, approvals, areas, blocks] = await Promise.all([
    store.list("tasks"),
    store.list("events"),
    store.list("messages"),
    store.list("approvals"),
    getAreas(),
    getDayBlocks(),
  ]);
  const state = buildTodayState({ tasks, events, messages, approvals }, new Date(nowMs), store.mode, areas, blocks);
  g.__todayCache = { at: nowMs, state };
  return state;
}

/** 무언가 바뀌면 부릅니다 — 과업 추가 즉시 숫자가 바뀌도록. */
export function invalidateToday(): void {
  g.__todayCache = undefined;
}
