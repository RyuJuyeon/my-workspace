// 공통 수집 순서(가이드 3.4, PROMPT 6-A) — 바깥에서 들어오는 모든 자료가 같은 7단계를 지납니다.
// ① 수집(어댑터) → ② 공통 형식 → ③ 개인정보 걸러 내기 → ④ 영역 분류 → ⑤ 회신 필요 판정 → ⑥ 저장 → ⑦ 알림
import { audit, getStore } from "@/lib/data";
import { callLLM } from "@/lib/llm";
import { redactPII } from "@/lib/privacy";
import { DEFAULT_AREAS, getAreas } from "@/lib/settings";
import { addDays, kstDate } from "@/lib/time";
import type { CalendarEvent, Message } from "@/lib/types";
import { classifyByRules, isSensitive, judgeNeedsReply, parseFrom, RULES } from "./classify";

/** ① 어댑터가 넘기는 날것의 메시지 */
export interface RawMessage {
  source: string; // 예: "gmail"
  externalId: string;
  channel: Message["channel"];
  from: string; // "이름 <주소>"
  subject: string;
  preview: string; // 서비스가 준 미리보기(본문 아님)
  receivedAt: string;
  labels?: string[];
}

export interface RawEvent {
  source: string;
  externalId: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  area?: string; // 캘린더 매핑으로 정해진 영역
}

const SUMMARY_MAX = 200;

/** ②~⑤: 공통 형식으로 맞추고 걸러 내고 분류 (저장 전 단계, AI 없이 테스트 가능) */
export function normalizeMessage(raw: RawMessage, now: Date = new Date(), areaCodes: Set<string> = new Set(DEFAULT_AREAS.map((a) => a.code))): {
  message: Message;
  needsAi: boolean;
} {
  const { name, email } = parseFrom(raw.from);
  const subject = raw.subject.trim() || "(제목 없음)";
  // ③ 개인정보: 요약에서도 연락처를 가리고, 민감 낱말이 있으면 표시
  const summary = redactPII(raw.preview.replace(/\s+/g, " ").trim()).text.slice(0, SUMMARY_MAX);
  const sensitive = isSensitive(`${subject} ${raw.preview}`);
  // ④ 규칙 분류
  const rule = classifyByRules({ fromEmail: email, subject, text: raw.preview });
  // ⑤ 회신 필요
  const needsReply = judgeNeedsReply({ fromEmail: email, subject, text: raw.preview, labels: raw.labels });
  const today = kstDate(now);
  return {
    message: {
      id: `m_${raw.source}_${raw.externalId}`,
      channel: raw.channel,
      fromName: name,
      replyTo: email,
      subject,
      summary,
      needsReply,
      area: rule?.area && areaCodes.has(rule.area) ? rule.area : RULES.default,
      receivedAt: raw.receivedAt,
      purgeAt: addDays(today, 7),
      hiddenUntil: null,
      status: "open",
      sensitive,
    },
    needsAi: !rule && !sensitive,
  };
}

/** 규칙으로 못 정한 것만 FAST 등급으로. 키가 없으면 기본값 그대로. */
async function aiClassify(m: Message, areas: Awaited<ReturnType<typeof getAreas>>): Promise<string> {
  const r = await callLLM({
    purpose: "classify-area",
    tier: "FAST",
    prompt: "classify-area",
    vars: {
      areas: areas.map((a) => `${a.code}: ${a.name} — ${a.description}`).join("\n"),
      subject: m.subject,
      summary: m.summary,
    },
    maxOutputTokens: 20,
    fallback: () => m.area,
  });
  const code = r.text.trim().toLowerCase().replace(/[^a-z]/g, "");
  return areas.some((a) => a.code === code) ? code : m.area;
}

export interface IngestResult {
  received: number;
  saved: number;
  skipped: number;
  needsReply: number;
}

/** ⑥ 저장 ⑦ 알림 — 이미 있는 건 건너뜁니다(같은 메일을 두 번 넣지 않음). */
export async function ingestMessages(raws: RawMessage[], now: Date = new Date()): Promise<IngestResult> {
  const store = getStore();
  const existing = new Set((await store.list("messages")).map((m) => m.id));
  const areas = await getAreas();
  const codes = new Set(areas.map((a) => a.code));
  let saved = 0;
  let needsReply = 0;
  for (const raw of raws) {
    const { message, needsAi } = normalizeMessage(raw, now, codes);
    if (existing.has(message.id)) continue;
    if (needsAi) message.area = await aiClassify(message, areas);
    await store.insert("messages", message);
    existing.add(message.id);
    saved++;
    if (message.needsReply) needsReply++;
  }
  if (saved > 0) {
    // ⑦ 알림: 지금은 기록만. 카카오 "나에게 보내기"를 붙이면 여기서 보냅니다.
    await audit("시스템", "새 메시지 수집", raws[0]?.source ?? "수집", `${saved}건 저장 · 회신 필요 ${needsReply}건`);
  }
  return { received: raws.length, saved, skipped: raws.length - saved, needsReply };
}

/** 일정: 같은 외부 일정은 고쳐 쓰고, 새 일정은 넣습니다. */
export async function ingestEvents(raws: RawEvent[]): Promise<{ saved: number; updated: number }> {
  const store = getStore();
  const codes = await getAreaCodesSet();
  let saved = 0;
  let updated = 0;
  for (const r of raws) {
    const id = `e_${r.source}_${r.externalId}`;
    const area = r.area && codes.has(r.area) ? r.area : classifyByRules({ subject: r.title })?.area ?? RULES.calendarDefault;
    const ev: CalendarEvent = {
      id,
      area,
      title: r.title || "(제목 없음)",
      start: r.start,
      end: r.end,
      source: "google",
      status: "confirmed",
      hiddenUntil: null,
    };
    const prev = await store.get("events", id);
    if (prev) {
      if (prev.title !== ev.title || prev.start !== ev.start || prev.end !== ev.end || prev.area !== ev.area) {
        await store.update("events", id, { title: ev.title, start: ev.start, end: ev.end, area: ev.area });
        updated++;
      }
    } else {
      await store.insert("events", ev);
      saved++;
    }
  }
  return { saved, updated };
}

async function getAreaCodesSet(): Promise<Set<string>> {
  return new Set((await getAreas()).map((a) => a.code));
}

/** 보관 기간(7일)이 지난 메시지는 요약을 지우고 정리 상태로(행은 남김 — 영구 삭제 없음). */
export async function purgeOldMessages(now: Date = new Date()): Promise<number> {
  const store = getStore();
  const today = kstDate(now);
  let n = 0;
  for (const m of await store.list("messages")) {
    if (m.status !== "trashed" && m.purgeAt < today && !m.sample) {
      await store.update("messages", m.id, { status: "trashed", summary: "(보관 기간 7일이 지나 요약을 지움)", replyTo: null });
      n++;
    }
  }
  return n;
}
