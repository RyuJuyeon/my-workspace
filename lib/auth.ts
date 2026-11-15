// 로그인(10단계) — ALLOWED_EMAIL 이 있으면 그 계정만 들어올 수 있습니다. 없으면 내 PC 전용(로그인 없음).
import { sign, verify } from "@/lib/crypto";

export const SESSION_COOKIE = "ws_session";
export const OAUTH_COOKIE = "ws_oauth";
const SESSION_DAYS = 14;

export function authRequired(): boolean {
  return Boolean(process.env.ALLOWED_EMAIL);
}

export function isAllowedEmail(email: string): boolean {
  const allowed = (process.env.ALLOWED_EMAIL ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return allowed.length === 0 || allowed.includes(email.toLowerCase());
}

export function makeSession(email: string): string {
  return sign({ email, exp: Date.now() + SESSION_DAYS * 86_400_000 });
}

export function readSession(token: string | undefined): { email: string } | null {
  const s = verify<{ email: string; exp: number }>(token);
  if (!s || s.exp < Date.now() || !isAllowedEmail(s.email)) return null;
  return { email: s.email };
}

export const sessionCookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: SESSION_DAYS * 86_400,
});
