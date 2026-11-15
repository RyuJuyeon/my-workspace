import { handle, ok } from "@/lib/http";
import { getTodayState } from "@/lib/today";

// 화면 전체 상태를 한 번에. 서버에서 60초 동안 재사용합니다.
export async function GET() {
  return handle(async () => ok(await getTodayState()));
}
