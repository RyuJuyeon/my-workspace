// 예약 작업 목록 — 이름·주기·설명을 한 파일에 모읍니다(PROMPT 6-B).
// 실행 경로는 두 가지뿐: ① PC 스케줄러(instrumentation.ts) ② /api/cron/[이름] (CRON_SECRET 필요).
import { runDue } from "@/lib/approval";
import { audit, getStore } from "@/lib/data";
import { backupLocalStore } from "@/lib/data/backup";
import { purgeOldMessages } from "@/lib/ingest/pipeline";
import { syncGoogle } from "@/lib/integrations/sync";
import { resumeOrders } from "@/lib/team/pipeline";
import { kstDate, kstTime } from "@/lib/time";
import { invalidateToday } from "@/lib/today";
import type { JobRun } from "@/lib/types";
import { writeDailyLog } from "@/lib/vault";

export type JobOutcome = { status: "ok" | "skipped" | "error"; message: string };

export interface JobDef {
  name: string;
  label: string;
  /** N분마다 */
  everyMinutes?: number;
  /** 매일 한국 시각 HH:MM */
  dailyAt?: string;
  /** PC에서만(파일 저장·긴 작업) */
  pcOnly?: boolean;
  run: () => Promise<JobOutcome>;
}

export const JOBS: JobDef[] = [
  {
    name: "run-approvals",
    label: "승인된 건 실행(취소 시간 지난 것)",
    everyMinutes: 1,
    run: async () => {
      const n = await runDue();
      if (n) invalidateToday();
      return { status: "ok", message: `실행 ${n}건` };
    },
  },
  {
    name: "resume-orders",
    label: "멈춘 업무 지시 이어받기",
    everyMinutes: 1,
    pcOnly: true,
    run: async () => {
      const n = await resumeOrders();
      return { status: n ? "ok" : "skipped", message: n ? `이어받음 ${n}건` : "이어받을 지시 없음" };
    },
  },
  {
    name: "sync-google",
    label: "Google 캘린더·Gmail 수집",
    everyMinutes: 5,
    run: async () => {
      const r = await syncGoogle();
      if (r.status === "ok") invalidateToday();
      return r;
    },
  },
  {
    name: "purge-messages",
    label: "7일 지난 메시지 요약 정리",
    dailyAt: "03:10",
    run: async () => {
      const n = await purgeOldMessages();
      return { status: "ok", message: `정리 ${n}건` };
    },
  },
  {
    name: "backup",
    label: "로컬 저장 파일 하루 1회 복사",
    dailyAt: "03:20",
    pcOnly: true,
    run: async () => backupLocalStore(),
  },
  {
    name: "daily-log",
    label: "두뇌 볼트에 하루 기록 남기기",
    dailyAt: "21:30",
    pcOnly: true,
    run: async () => writeDailyLog(kstDate()),
  },
];

export function findJob(name: string): JobDef | undefined {
  return JOBS.find((j) => j.name === name);
}

/** 한국 시각 기준으로 이번 분에 돌 차례인지 — 순수 함수 */
export function isDue(job: JobDef, now: Date): boolean {
  const hm = kstTime(now);
  if (job.dailyAt) return hm === job.dailyAt;
  if (job.everyMinutes) {
    const minutes = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
    return minutes % job.everyMinutes === 0;
  }
  return false;
}

export function minuteKey(now: Date): string {
  return `${kstDate(now)} ${kstTime(now)}`;
}

const NETWORKISH = /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|요청 실패 5\d\d/i;
const running = new Set<string>();

/**
 * 작업 하나 실행. 같은 분에 두 번 돌지 않고, 네트워크 실패가 이어지면 몇 분 조용히 기다립니다.
 * force=true 는 /api/cron 에서 부를 때(같은 분 중복만 막음).
 */
export async function runJob(name: string, now: Date = new Date(), opts: { force?: boolean } = {}): Promise<JobOutcome> {
  const job = findJob(name);
  if (!job) return { status: "error", message: "없는 작업" };
  if (job.pcOnly && process.env.VERCEL) return { status: "skipped", message: "클라우드에서는 건너뜀(PC 전용)" };
  if (running.has(name)) return { status: "skipped", message: "이미 실행 중" };

  const store = getStore();
  const key = minuteKey(now);
  const prev = await store.get("jobs", name);
  if (prev?.lastMinuteKey === key) return { status: "skipped", message: "이번 분에 이미 실행함" };
  if (!opts.force && prev?.quietUntil && now.getTime() < Date.parse(prev.quietUntil)) {
    return { status: "skipped", message: "네트워크 실패로 잠시 쉬는 중" };
  }

  running.add(name);
  let outcome: JobOutcome;
  try {
    outcome = await job.run();
  } catch (e) {
    outcome = { status: "error", message: e instanceof Error ? e.message : "알 수 없는 오류" };
  } finally {
    running.delete(name);
  }

  const failed = outcome.status === "error";
  const streak = failed ? (prev?.failStreak ?? 0) + 1 : 0;
  const quiet = failed && NETWORKISH.test(outcome.message)
    ? new Date(now.getTime() + Math.min(30, 5 * streak) * 60_000).toISOString()
    : null;
  const row: JobRun = {
    id: name,
    lastRunAt: now.toISOString(),
    lastMinuteKey: key,
    lastStatus: outcome.status,
    lastMessage: outcome.message.slice(0, 200),
    failStreak: streak,
    quietUntil: quiet,
  };
  if (prev) await store.update("jobs", name, row);
  else await store.insert("jobs", row);
  // 실패해도 조용히: 3번 연속 실패할 때만 감사 로그에 남깁니다.
  if (failed && streak === 3) await audit("시스템", "예약 작업 연속 실패", job.label, outcome.message);
  return outcome;
}

/** 스케줄러 한 번 돌기: 이번 분에 차례인 작업들 */
export async function tick(now: Date = new Date()): Promise<string[]> {
  const ran: string[] = [];
  for (const job of JOBS) {
    if (isDue(job, now)) {
      await runJob(job.name, now);
      ran.push(job.name);
    }
  }
  return ran;
}
