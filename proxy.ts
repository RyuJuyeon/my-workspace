// 접근 통제(10단계) — ALLOWED_EMAIL 이 있으면 로그인한 허용 계정만 화면·API를 볼 수 있습니다.
// ALLOWED_EMAIL 이 없으면(내 PC 전용) 그대로 통과. 서버는 127.0.0.1 에서만 열립니다.
import { NextResponse, type NextRequest } from "next/server";
import { authRequired, readSession, SESSION_COOKIE } from "@/lib/auth";

const OPEN = ["/login", "/api/auth/", "/api/cron/", "/api/health"];

export function proxy(req: NextRequest) {
  if (!authRequired()) return NextResponse.next();
  const path = req.nextUrl.pathname;
  if (OPEN.some((p) => path === p || path.startsWith(p))) return NextResponse.next();
  if (readSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (path.startsWith("/api/")) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
