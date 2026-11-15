import { runDue } from "@/lib/approval";
import { handle, ok } from "@/lib/http";
import { invalidateToday } from "@/lib/today";

// 승인됐고 취소 시간이 지난 건을 실행 관문(executeApproval)으로 넘깁니다.
// 10단계에서는 PC 스케줄러가 1분마다 이 주소를 부릅니다.
export async function POST() {
  return handle(async () => {
    const executed = await runDue();
    if (executed) invalidateToday();
    return ok({ executed });
  });
}
