import { audit, getStore } from "@/lib/data";
import { hasEncryptionKey } from "@/lib/crypto";
import { body, fail, handle, ok } from "@/lib/http";
import { disconnect, getIntegration, googleConfigured, listCalendars, writeEnabled } from "@/lib/integrations/google";
import { JOBS, runJob } from "@/lib/jobs";
import { getAreaCodes, getAreas } from "@/lib/settings";
import { invalidateToday } from "@/lib/today";

// 설정 화면의 "연동 상태" 카드. 계정은 가려서, 토큰·비밀값은 절대 내보내지 않습니다.
export async function GET() {
  return handle(async () => {
    const store = getStore();
    const integ = await getIntegration();
    const jobs = await store.list("jobs");
    const settings = await store.get("settings", "settings");
    let calendars: { id: string; name: string; primary: boolean }[] = [];
    let calendarError: string | null = null;
    if (integ?.connected) {
      try {
        calendars = (await listCalendars()).map((c) => ({ id: c.id, name: c.summary, primary: Boolean(c.primary) }));
      } catch (e) {
        calendarError = e instanceof Error ? e.message : "캘린더 목록을 못 읽음";
      }
    }
    return ok({
      google: {
        configured: googleConfigured(),
        encryptionKey: hasEncryptionKey(),
        writeEnabled: writeEnabled(),
        connected: Boolean(integ?.connected),
        account: integ?.account ?? null,
        scopes: integ?.scopes ?? [],
        lastSyncAt: integ?.lastSyncAt ?? null,
        lastError: integ?.lastError ?? calendarError,
        lastResult: integ?.lastResult ?? null,
      },
      calendars,
      calendarMap: settings?.calendarMap ?? {},
      areas: (await getAreas()).map((a) => ({ code: a.code, name: a.name })),
      cronSecret: Boolean(process.env.CRON_SECRET),
      jobs: JOBS.map((j) => {
        const r = jobs.find((x) => x.id === j.name);
        return {
          name: j.name,
          label: j.label,
          schedule: j.dailyAt ? `매일 ${j.dailyAt}` : `${j.everyMinutes}분마다`,
          lastRunAt: r?.lastRunAt ?? null,
          lastStatus: r?.lastStatus ?? null,
          lastMessage: r?.lastMessage ?? null,
        };
      }),
    });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{
      action?: "sync" | "disconnect" | "calendarMap" | "runJob";
      job?: string;
      calendarMap?: Record<string, { area: string; include: boolean; name: string }>;
    }>(req);
    const store = getStore();
    if (b.action === "sync") {
      const r = await runJob("sync-google", new Date(), { force: true });
      invalidateToday();
      return ok(r);
    }
    if (b.action === "runJob" && b.job) {
      return ok(await runJob(b.job, new Date(), { force: true }));
    }
    if (b.action === "disconnect") {
      await disconnect();
      await audit("사람", "Google 연결 끊기", "Google", "토큰 삭제");
      return ok({ ok: true });
    }
    if (b.action === "calendarMap" && b.calendarMap) {
      const codes = await getAreaCodes();
      const clean = Object.fromEntries(
        Object.entries(b.calendarMap)
          .filter(([, v]) => codes.has(v.area))
          .map(([k, v]) => [k, { area: v.area, include: Boolean(v.include), name: String(v.name).slice(0, 80) }]),
      );
      const s = await store.get("settings", "settings");
      if (s) await store.update("settings", "settings", { calendarMap: clean });
      else await store.insert("settings", { id: "settings", monthlyBudgetUsd: 10, calendarMap: clean });
      await audit("사람", "캘린더 매핑 저장", "캘린더", `${Object.keys(clean).length}개`);
      return ok({ ok: true });
    }
    return fail("동작이 올바르지 않습니다.");
  });
}
