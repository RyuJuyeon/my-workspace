import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { hasEncryptionKey, sign } from "@/lib/crypto";
import { OAUTH_COOKIE } from "@/lib/auth";
import { authUrl, connectScopes, googleConfigured, LOGIN_SCOPES } from "@/lib/integrations/google";

// /api/auth/google?purpose=login  — 로그인
// /api/auth/google?purpose=connect — 캘린더·Gmail 연결(권한은 최소)
export async function GET(req: NextRequest) {
  const purpose = req.nextUrl.searchParams.get("purpose") === "login" ? "login" : "connect";
  const back = purpose === "login" ? "/login" : "/settings";
  if (!googleConfigured()) {
    return NextResponse.redirect(new URL(`${back}?error=${encodeURIComponent("GOOGLE_CLIENT_ID·SECRET 이 .env.local 에 없습니다")}`, req.url));
  }
  if (!hasEncryptionKey()) {
    return NextResponse.redirect(new URL(`${back}?error=${encodeURIComponent("ENCRYPTION_KEY 가 없습니다. 실행.bat 을 다시 실행하세요")}`, req.url));
  }
  const state = randomBytes(16).toString("base64url");
  const res = NextResponse.redirect(
    authUrl({
      origin: req.nextUrl.origin,
      state,
      scopes: purpose === "login" ? LOGIN_SCOPES : connectScopes(),
      offline: purpose === "connect",
    }),
  );
  res.cookies.set(OAUTH_COOKIE, sign({ state, purpose, exp: Date.now() + 10 * 60_000 }), {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 600,
  });
  return res;
}
