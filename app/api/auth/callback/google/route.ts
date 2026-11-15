import { NextResponse, type NextRequest } from "next/server";
import { audit } from "@/lib/data";
import { verify } from "@/lib/crypto";
import { authRequired, isAllowedEmail, makeSession, OAUTH_COOKIE, readSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { exchangeCode, saveConnection } from "@/lib/integrations/google";

// Google 동의 화면에서 돌아오는 주소. 콘솔의 "승인된 리디렉션 URI"와 글자까지 같아야 합니다.
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const saved = verify<{ state: string; purpose: "login" | "connect"; exp: number }>(req.cookies.get(OAUTH_COOKIE)?.value);
  const back = (path: string, msg: string) => {
    const r = NextResponse.redirect(new URL(`${path}?${msg}`, req.url));
    r.cookies.delete(OAUTH_COOKIE);
    return r;
  };
  if (!saved || saved.exp < Date.now() || saved.state !== q.get("state")) {
    return back("/settings", `error=${encodeURIComponent("연결 요청이 만료됐거나 맞지 않습니다. 다시 시도하세요")}`);
  }
  const target = saved.purpose === "login" ? "/login" : "/settings";
  if (q.get("error")) return back(target, `error=${encodeURIComponent("동의하지 않아 취소됐습니다")}`);

  try {
    const { tokens, email } = await exchangeCode(q.get("code") ?? "", req.nextUrl.origin);
    if (!isAllowedEmail(email)) {
      await audit("시스템", "로그인 거절", "허용되지 않은 계정", "ALLOWED_EMAIL 불일치");
      return back(target, `error=${encodeURIComponent("허용되지 않은 계정입니다")}`);
    }
    const secure = req.nextUrl.protocol === "https:";
    if (saved.purpose === "login") {
      const r = back("/today", "login=ok");
      r.cookies.set(SESSION_COOKIE, makeSession(email), sessionCookieOptions(secure));
      await audit("사람", "로그인", "Google", "성공");
      return r;
    }
    // 연결: 로그인이 필요한 환경이면 로그인한 상태에서만
    if (authRequired() && !readSession(req.cookies.get(SESSION_COOKIE)?.value)) {
      return back("/login", `error=${encodeURIComponent("먼저 로그인하세요")}`);
    }
    await saveConnection(tokens, email);
    await audit("사람", "Google 연결", "Google", `권한 ${tokens.scope.split(" ").length}개`);
    return back("/settings", "google=connected");
  } catch (e) {
    const msg = e instanceof Error && e.message.startsWith("[") ? e.message : "연결 중 오류가 났습니다";
    return back(target, `error=${encodeURIComponent(msg)}`);
  }
}
