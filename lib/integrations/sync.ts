// Google 수집 — 캘린더(오늘 전후 2주) + Gmail(최근 3일 받은편지함). 공통 수집 순서로 넘깁니다.
import { getStore } from "@/lib/data";
import { ingestEvents, ingestMessages, type RawEvent } from "@/lib/ingest/pipeline";
import { addDays, kstDate, kstToIso } from "@/lib/time";
import { getIntegration, googleConfigured, listCalendars, listEvents, listRecentMail, type GEvent } from "./google";

export type SyncOutcome = { status: "ok" | "skipped" | "error"; message: string };

function toIso(t: { dateTime?: string; date?: string }, endOfDay = false): string {
  if (t.dateTime) return new Date(t.dateTime).toISOString();
  // 하루 종일 일정
  return kstToIso(t.date ?? kstDate(), endOfDay ? "23:59" : "00:00");
}

export async function syncGoogle(now: Date = new Date()): Promise<SyncOutcome> {
  if (!googleConfigured()) return { status: "skipped", message: "GOOGLE_CLIENT_ID 미설정 — 건너뜀" };
  const integ = await getIntegration();
  if (!integ?.connected) return { status: "skipped", message: "Google 미연결 — 건너뜀" };

  const store = getStore();
  try {
    // 캘린더: 설정 화면의 매핑을 따름. 매핑이 없으면 기본 캘린더만.
    const settings = await store.get("settings", "settings");
    const map = settings?.calendarMap ?? {};
    const calendars = await listCalendars();
    const targets = calendars.filter((c) => (map[c.id] ? map[c.id].include : Boolean(c.primary)));
    const today = kstDate(now);
    const timeMin = kstToIso(addDays(today, -1), "00:00");
    const timeMax = kstToIso(addDays(today, 14), "23:59");
    const rawEvents: RawEvent[] = [];
    for (const c of targets) {
      const items: GEvent[] = await listEvents(c.id, timeMin, timeMax);
      for (const e of items) {
        rawEvents.push({
          source: "google",
          externalId: e.id,
          calendarId: c.id,
          title: e.summary ?? "",
          start: toIso(e.start),
          end: toIso(e.end, Boolean(e.end.date)),
          area: map[c.id]?.area,
        });
      }
    }
    const ev = await ingestEvents(rawEvents);

    // Gmail: 보낸 이·제목·미리보기만
    const mails = await listRecentMail();
    const msg = await ingestMessages(
      mails.map((m) => ({
        source: "gmail",
        externalId: m.id,
        channel: "mail" as const,
        from: m.from,
        subject: m.subject,
        preview: m.snippet,
        receivedAt: m.receivedAt,
        labels: m.labels,
      })),
      now,
    );

    const message = `일정 새로 ${ev.saved}·변경 ${ev.updated} / 메일 새로 ${msg.saved}(회신 필요 ${msg.needsReply})`;
    await store.update("integrations", "google", { lastSyncAt: now.toISOString(), lastError: null, lastResult: message });
    return { status: "ok", message };
  } catch (e) {
    const message = e instanceof Error ? e.message : "알 수 없는 오류";
    await store.update("integrations", "google", { lastError: message, lastSyncAt: now.toISOString() });
    return { status: "error", message };
  }
}
