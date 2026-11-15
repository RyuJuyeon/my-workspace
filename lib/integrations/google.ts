// Google 연동 — 로그인·캘린더·Gmail (가이드 5.1)
// 클라이언트 ID·보안 비밀은 .env.local 에만 둡니다. 토큰은 ENCRYPTION_KEY 로 암호화해 저장합니다.
// 발송·일정 쓰기 함수(sendGmail, createGmailDraft, insertCalendarEvent)는 lib/approval/actions.ts 에서만 부릅니다.
import { getStore } from "@/lib/data";
import { decrypt, encrypt, maskAccount } from "@/lib/crypto";
import type { Integration } from "@/lib/types";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const CAL = "https://www.googleapis.com/calendar/v3";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

/** 쓰기(발송·일정 확정)는 승인함이 안정된 뒤 GOOGLE_WRITE_ENABLED=1 로 켭니다(가이드 6단계 ⑤). */
export function writeEnabled(): boolean {
  return process.env.GOOGLE_WRITE_ENABLED === "1";
}

/** 권한은 최소로: 기본은 읽기만. 쓰기를 켜면 발송·초안·일정 쓰기 권한을 추가로 요청합니다. */
export function connectScopes(): string[] {
  const s = [
    "openid",
    "email",
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/gmail.readonly",
  ];
  if (writeEnabled()) {
    s.push(
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/gmail.compose",
      "https://www.googleapis.com/auth/calendar.events",
    );
  }
  return s;
}
export const LOGIN_SCOPES = ["openid", "email"];

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function redirectUri(origin: string): string {
  // 브라우저가 연 주소 그대로 돌아와야 쿠키(state)가 맞습니다. 콘솔에 localhost 와 127.0.0.1 둘 다 등록하세요.
  const base = (process.env.APP_PUBLIC_URL || origin).replace(/\/$/, "");
  return `${base}/api/auth/callback/google`;
}

export function authUrl(opts: { origin: string; state: string; scopes: string[]; offline: boolean }): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(opts.origin),
    response_type: "code",
    scope: opts.scopes.join(" "),
    state: opts.state,
    include_granted_scopes: "true",
  });
  if (opts.offline) {
    p.set("access_type", "offline");
    p.set("prompt", "consent");
  }
  return `${AUTH_URL}?${p.toString()}`;
}

interface Tokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number; // ms
  scope: string;
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens & { id_token?: string }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      ...body,
    }),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new Error(`[Google] 토큰 요청 실패: ${String(json.error ?? res.status)}`);
  return {
    access_token: String(json.access_token),
    refresh_token: json.refresh_token ? String(json.refresh_token) : undefined,
    expires_at: Date.now() + Number(json.expires_in ?? 3600) * 1000 - 60_000,
    scope: String(json.scope ?? ""),
    id_token: json.id_token ? String(json.id_token) : undefined,
  };
}

export async function exchangeCode(code: string, origin: string): Promise<{ tokens: Tokens; email: string }> {
  const tokens = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
  const res = await fetch(USERINFO_URL, { headers: { authorization: `Bearer ${tokens.access_token}` } });
  const info = (await res.json()) as { email?: string; email_verified?: boolean };
  if (!res.ok || !info.email || info.email_verified === false) throw new Error("[Google] 계정 메일을 확인하지 못했습니다.");
  return { tokens, email: info.email.toLowerCase() };
}

export async function getIntegration(): Promise<Integration | null> {
  return getStore().get("integrations", "google");
}

export async function saveConnection(tokens: Tokens, email: string): Promise<void> {
  const store = getStore();
  const prev = await getIntegration();
  // 다시 연결할 때 refresh_token 이 안 오면 예전 것을 유지
  let refresh = tokens.refresh_token;
  if (!refresh && prev?.tokenEnc) {
    try {
      refresh = (JSON.parse(decrypt(prev.tokenEnc)) as Tokens).refresh_token;
    } catch {
      /* 예전 토큰을 못 읽으면 새로 받은 것만 */
    }
  }
  const row: Integration = {
    id: "google",
    connected: true,
    account: maskAccount(email),
    scopes: tokens.scope.split(" ").filter(Boolean),
    tokenEnc: encrypt(JSON.stringify({ ...tokens, refresh_token: refresh })),
    lastSyncAt: prev?.lastSyncAt ?? null,
    lastError: null,
    lastResult: prev?.lastResult ?? null,
  };
  if (prev) await store.update("integrations", "google", row);
  else await store.insert("integrations", row);
}

/** 연결 끊기: 토큰을 지우고 상태만 남깁니다. */
export async function disconnect(): Promise<void> {
  const prev = await getIntegration();
  if (prev) await getStore().update("integrations", "google", { connected: false, tokenEnc: null, scopes: [] });
}

async function accessToken(): Promise<string> {
  const integ = await getIntegration();
  if (!integ?.connected || !integ.tokenEnc) throw new NotConnectedError();
  const t = JSON.parse(decrypt(integ.tokenEnc)) as Tokens;
  if (Date.now() < t.expires_at) return t.access_token;
  if (!t.refresh_token) throw new Error("[Google] 다시 연결이 필요합니다(갱신 토큰 없음).");
  const n = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token });
  await getStore().update("integrations", "google", {
    tokenEnc: encrypt(JSON.stringify({ ...t, access_token: n.access_token, expires_at: n.expires_at })),
  });
  return n.access_token;
}

export class NotConnectedError extends Error {
  constructor() {
    super("Google 미연결");
  }
}

async function gget<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken()}` } });
  if (!res.ok) throw new Error(`[Google] 요청 실패 ${res.status}`);
  return (await res.json()) as T;
}

async function gpost<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`[Google] 요청 실패 ${res.status}`);
  return (await res.json()) as T;
}

// ── 캘린더 ────────────────────────────────
export interface GCalendar {
  id: string;
  summary: string;
  primary?: boolean;
}
export async function listCalendars(): Promise<GCalendar[]> {
  const r = await gget<{ items?: GCalendar[] }>(`${CAL}/users/me/calendarList`);
  return (r.items ?? []).map((c) => ({ id: c.id, summary: c.summary, primary: c.primary }));
}

export interface GEvent {
  id: string;
  summary?: string;
  status?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}
export async function listEvents(calendarId: string, timeMin: string, timeMax: string): Promise<GEvent[]> {
  const p = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "100" });
  const r = await gget<{ items?: GEvent[] }>(`${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${p}`);
  return (r.items ?? []).filter((e) => e.status !== "cancelled");
}

// ── Gmail(읽기) ───────────────────────────
export interface GMailMeta {
  id: string;
  from: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  labels: string[];
}
export async function listRecentMail(query = "in:inbox newer_than:3d", max = 30): Promise<GMailMeta[]> {
  const list = await gget<{ messages?: { id: string }[] }>(
    `${GMAIL}/messages?${new URLSearchParams({ q: query, maxResults: String(max) })}`,
  );
  const out: GMailMeta[] = [];
  for (const { id } of list.messages ?? []) {
    // 본문은 받지 않고 머리글(보낸 이·제목·날짜)과 서비스 미리보기만 받습니다.
    const m = await gget<{
      id: string;
      snippet?: string;
      internalDate?: string;
      labelIds?: string[];
      payload?: { headers?: { name: string; value: string }[] };
    }>(`${GMAIL}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
    const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
    out.push({
      id: m.id,
      from: h("from"),
      subject: h("subject"),
      snippet: decodeEntities(m.snippet ?? ""),
      receivedAt: new Date(Number(m.internalDate ?? Date.now())).toISOString(),
      labels: m.labelIds ?? [],
    });
  }
  return out;
}

function decodeEntities(s: string): string {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

// ── 쓰기: 승인된 건만, actions.ts 에서만 호출 ─────────
function rfc822(to: string, subject: string, body: string): string {
  const enc = (s: string) => `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
  const msg = [
    `To: ${to}`,
    `Subject: ${enc(subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body, "utf8").toString("base64"),
  ].join("\r\n");
  return Buffer.from(msg, "utf8").toString("base64url");
}

export async function sendGmail(to: string, subject: string, body: string): Promise<string> {
  const r = await gpost<{ id: string }>(`${GMAIL}/messages/send`, { raw: rfc822(to, subject, body) });
  return r.id;
}

export async function createGmailDraft(to: string, subject: string, body: string): Promise<string> {
  const r = await gpost<{ id: string }>(`${GMAIL}/drafts`, { message: { raw: rfc822(to, subject, body) } });
  return r.id;
}

export async function insertCalendarEvent(title: string, start: string, end: string): Promise<string> {
  const r = await gpost<{ id: string }>(`${CAL}/calendars/primary/events`, {
    summary: title,
    start: { dateTime: start },
    end: { dateTime: end },
  });
  return r.id;
}

export function hasScope(integ: Integration | null, scope: string): boolean {
  return Boolean(integ?.scopes.some((s) => s === scope || s.endsWith(scope)));
}
