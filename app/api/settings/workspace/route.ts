import { audit, getStore } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import {
  DEFAULT_AREAS,
  getAreas,
  getDashboards,
  getDayBlocks,
  SettingsError,
  validateAreas,
  validateBlocks,
  validateDashboards,
} from "@/lib/settings";
import { invalidateToday } from "@/lib/today";
import type { Area, DayBlock, DashboardEntry, Settings } from "@/lib/types";

export async function GET() {
  return handle(async () => ok({ areas: await getAreas(), dayBlocks: await getDayBlocks(), dashboards: await getDashboards() }));
}

// { areas } | { dayBlocks } | { dashboards } 중 하나를 저장
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ areas?: Partial<Area>[]; dayBlocks?: Partial<DayBlock>[]; dashboards?: { types?: string[]; items?: Partial<DashboardEntry>[] } }>(req);
    const store = getStore();
    const prev = await store.get("settings", "settings");
    let patch: Partial<Settings>;
    let what: string;
    try {
      if (b.areas) {
        patch = { areas: validateAreas(b.areas, prev?.areas ?? DEFAULT_AREAS) };
        what = `영역 ${patch.areas!.length}개`;
      } else if (b.dayBlocks) {
        patch = { dayBlocks: validateBlocks(b.dayBlocks) };
        what = `시간대 ${patch.dayBlocks!.length}개`;
      } else if (b.dashboards) {
        patch = { dashboards: validateDashboards(b.dashboards) };
        what = `사이트 ${patch.dashboards!.items.length}개`;
      } else return fail("저장할 내용이 없습니다.");
    } catch (e) {
      if (e instanceof SettingsError) return fail(e.message);
      throw e;
    }
    if (prev) await store.update("settings", "settings", patch);
    else await store.insert("settings", { id: "settings", monthlyBudgetUsd: 10, ...patch });
    await audit("사람", "작업 공간 설정 저장", "설정", what);
    invalidateToday();
    return ok({ ok: true, ...patch });
  });
}
