// 직접 넣는 일정(구글 일정은 읽기 전용 — 구글 캘린더에서 고침)
import { kstToIso } from "@/lib/time";

export interface EventInput {
  title?: string;
  area?: string;
  date?: string;
  start?: string;
  end?: string;
}

/** 입력 검사 — 순수 함수. 문제가 있으면 문장을, 없으면 저장할 값을 돌려줍니다. */
export function cleanEventInput(b: EventInput, areaCodes: Set<string>): { error: string } | { title: string; area: string; start: string; end: string } {
  const title = String(b.title ?? "").trim().slice(0, 100);
  if (!title) return { error: "일정 제목을 입력하세요." };
  if (!b.date || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return { error: "날짜를 고르세요." };
  const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!b.start || !hm.test(b.start)) return { error: "시작 시각을 고르세요." };
  const end = b.end && hm.test(b.end) ? b.end : b.start;
  if (end < b.start) return { error: "끝 시각이 시작보다 빠릅니다." };
  const area = b.area && areaCodes.has(b.area) ? b.area : [...areaCodes][0];
  return { title, area, start: kstToIso(b.date, b.start), end: kstToIso(b.date, end === b.start ? addMinutes(b.start, 50) : end) };
}

function addMinutes(hm: string, m: number): string {
  const t = Math.min(23 * 60 + 59, Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) + m);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
