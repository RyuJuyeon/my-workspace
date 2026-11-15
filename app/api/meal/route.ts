import { type NextRequest } from "next/server";
import { fail, handle, ok } from "@/lib/http";
import { ALLERGENS, getMeals, SCHOOL, weekRange } from "@/lib/meal";
import { kstDate } from "@/lib/time";

// /api/meal            → 이번 주(월~금)
// /api/meal?date=YYYY-MM-DD → 그 날이 있는 주
// /api/meal?today=1    → 오늘만(오늘 화면의 한 줄 요약용)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const q = req.nextUrl.searchParams;
    const date = q.get("date") ?? kstDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("날짜 형식이 올바르지 않습니다.");
    const range = q.get("today") ? { from: kstDate(), to: kstDate() } : weekRange(date);
    try {
      const meals = await getMeals(range.from, range.to);
      return ok({ school: SCHOOL.name, homepage: SCHOOL.homepage, ...range, today: kstDate(), meals, allergens: ALLERGENS, keyed: Boolean(process.env.NEIS_API_KEY) });
    } catch (e) {
      const msg = e instanceof Error && e.message.startsWith("[") ? e.message : "[급식] 나이스에 연결하지 못했습니다(인터넷 연결 확인).";
      return ok({ school: SCHOOL.name, homepage: SCHOOL.homepage, ...range, today: kstDate(), meals: [], allergens: ALLERGENS, error: msg });
    }
  });
}
