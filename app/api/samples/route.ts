import { fail, handle, ok } from "@/lib/http";
import { requestSampleCleanup, sampleStatus } from "@/lib/samples";
import { invalidateToday } from "@/lib/today";

// 예시 데이터 정리 — 남은 개수 확인(GET), 휴지통 이동 승인 요청 만들기(POST).
// 실제 이동은 승인함에서 사람이 승인해야 일어납니다.
export async function GET() {
  return handle(async () => ok(await sampleStatus()));
}

export async function POST() {
  return handle(async () => {
    const before = await sampleStatus();
    if (before.remaining === 0 && before.sampleApprovals === 0) return fail("정리할 예시 자료가 없습니다.", 404);
    const r = await requestSampleCleanup();
    invalidateToday();
    return ok(r, { status: 201 });
  });
}
