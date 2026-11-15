import { timingSafeEqual } from "node:crypto";
import { findJob, runJob } from "@/lib/jobs";
import { fail, handle, ok } from "@/lib/http";

// 예약 작업의 문 하나 — CRON_SECRET 이 맞을 때만 실행합니다(절대 8원칙 8).
// Vercel 예약 작업은 Authorization: Bearer <CRON_SECRET> 을 보냅니다.
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : req.headers.get("x-cron-secret") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: Request, ctx: RouteContext<"/api/cron/[job]">) {
  return handle(async () => {
    if (!authorized(req)) return fail("거절: 비밀 토큰이 없거나 맞지 않습니다.", 401);
    const { job } = await ctx.params;
    if (!findJob(job)) return fail("없는 작업입니다.", 404);
    return ok(await runJob(job, new Date(), { force: true }));
  });
}

export const GET = run;
export const POST = run;
