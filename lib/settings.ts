// 작업 공간 설정 — 영역·하루 시간대·대시보드.
// 화면(설정)에서 고친 값은 저장 창구의 settings 에 두고, 없으면 config/*.json 의 기본값을 씁니다.
// (config 파일 자체는 앱이 고치지 않습니다 — 기본값 보관용)
import areasConfig from "@/config/areas.json";
import dashboardsConfig from "@/config/dashboards.json";
import dayConfig from "@/config/day.json";
import { getStore } from "@/lib/data";
import type { Area, DayBlock, DashboardEntry } from "@/lib/types";

export const DEFAULT_AREAS = areasConfig.areas as Area[];
export const DEFAULT_BLOCKS = dayConfig.blocks as DayBlock[];
export const DEFAULT_DASHBOARDS = {
  types: dashboardsConfig.types as string[],
  items: dashboardsConfig.items as DashboardEntry[],
};

async function settings() {
  return getStore().get("settings", "settings");
}

export async function getAreas(): Promise<Area[]> {
  return (await settings())?.areas ?? DEFAULT_AREAS;
}
export async function getAreaCodes(): Promise<Set<string>> {
  return new Set((await getAreas()).map((a) => a.code));
}
export async function getDayBlocks(): Promise<DayBlock[]> {
  return (await settings())?.dayBlocks ?? DEFAULT_BLOCKS;
}
export async function getDashboards(): Promise<{ types: string[]; items: DashboardEntry[] }> {
  return (await settings())?.dashboards ?? DEFAULT_DASHBOARDS;
}

// ── 검사(순수 함수) ─────────────────────────
const HEX = /^#[0-9a-fA-F]{6}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class SettingsError extends Error {}

/** 영역: 이름·색·설명만 고칠 수 있고 코드는 바꾸지 않습니다(자료가 코드로 연결됨). 기존 영역은 빼지 못합니다. */
export function validateAreas(next: Partial<Area>[], prev: Area[]): Area[] {
  const out: Area[] = [];
  const used = new Set<string>();
  for (const a of next) {
    const name = String(a.name ?? "").trim().slice(0, 20);
    if (!name) throw new SettingsError("영역 이름을 비울 수 없습니다.");
    const color = HEX.test(String(a.color)) ? String(a.color) : "#6b7785";
    let code = String(a.code ?? "").trim();
    if (!code || !prev.some((p) => p.code === code)) {
      // 새 영역: 겹치지 않는 코드를 만듦
      let i = out.length + prev.length + 1;
      do code = `area${i++}`;
      while (used.has(code) || prev.some((p) => p.code === code));
    }
    if (used.has(code)) throw new SettingsError("같은 영역이 두 번 들어 있습니다.");
    used.add(code);
    out.push({ code, name, color, description: String(a.description ?? "").trim().slice(0, 80) });
  }
  const missing = prev.filter((p) => !used.has(p.code));
  if (missing.length) throw new SettingsError(`기존 영역은 뺄 수 없습니다(자료가 연결됨): ${missing.map((m) => m.name).join(", ")}`);
  if (out.length > 12) throw new SettingsError("영역은 12개까지 만들 수 있습니다.");
  return out;
}

export function validateBlocks(next: Partial<DayBlock>[]): DayBlock[] {
  if (next.length === 0) throw new SettingsError("시간대는 하나 이상 있어야 합니다.");
  if (next.length > 8) throw new SettingsError("시간대는 8개까지 만들 수 있습니다.");
  const out = next.map((b, i) => {
    const name = String(b.name ?? "").trim().slice(0, 30);
    const start = String(b.start ?? "");
    const end = String(b.end ?? "");
    if (!name) throw new SettingsError(`${i + 1}번째 시간대 이름이 비었습니다.`);
    if (!HM.test(start) || !HM.test(end) || start >= end) throw new SettingsError(`"${name}"의 시작·끝 시각을 확인하세요(예: 08:30–12:30).`);
    return { code: String(b.code || `b${i + 1}`).slice(0, 20), name, start, end };
  });
  const sorted = [...out].sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end) throw new SettingsError(`"${sorted[i - 1].name}"과 "${sorted[i].name}" 시간이 겹칩니다.`);
  }
  return sorted;
}

export function validateDashboards(next: { types?: unknown; items?: Partial<DashboardEntry>[] }): { types: string[]; items: DashboardEntry[] } {
  const items = (next.items ?? []).slice(0, 60).map((i) => {
    const name = String(i.name ?? "").trim().slice(0, 40);
    if (!name) throw new SettingsError("사이트 이름을 비울 수 없습니다.");
    const url = String(i.url ?? "").trim();
    if (url) {
      let ok = false;
      try {
        ok = new URL(url).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) throw new SettingsError(`"${name}" 주소는 https:// 로 시작해야 합니다.`);
    }
    return {
      name,
      url,
      type: String(i.type ?? "기타").trim().slice(0, 20) || "기타",
      tags: (Array.isArray(i.tags) ? i.tags : String(i.tags ?? "").split(","))
        .map((t) => String(t).trim())
        .filter(Boolean)
        .slice(0, 6),
      embed: Boolean(i.embed),
      note: i.note ? String(i.note).slice(0, 80) : undefined,
    };
  });
  const types = [...new Set([...(Array.isArray(next.types) ? next.types.map(String) : []), ...items.map((i) => i.type)])].filter(Boolean);
  return { types, items };
}
