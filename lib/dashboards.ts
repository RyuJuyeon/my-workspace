// 대시보드 모음 — 설정은 config/dashboards.json, 정리는 순수 함수.
import type { DashboardEntry } from "@/lib/types";

export type DashboardItem = DashboardEntry;

/** 주소 검사: https 만 허용(javascript: 같은 주소는 막음) */
export function safeUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function groupDashboards(items: DashboardItem[], types: string[]) {
  const order = [...types, ...items.map((i) => i.type).filter((t) => !types.includes(t))];
  return [...new Set(order)]
    .map((type) => ({
      type,
      items: items.filter((i) => i.type === type).map((i) => ({ ...i, url: safeUrl(i.url) ?? "" })),
    }))
    .filter((g) => g.items.length > 0);
}
