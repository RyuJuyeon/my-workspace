// 학교 급식 — 나이스 교육정보 개방 포털(open.neis.go.kr)의 공개 급식 API.
// 개인정보가 없는 공개 자료라 저장하지 않고 6시간 동안 메모리에만 둡니다. AI를 거치지 않습니다.
import schoolConfig from "@/config/school.json";
import { addDays, kstDate } from "@/lib/time";

// NEIS_HUB 는 시험용(가짜 서버)으로만 바꿉니다.
const HUB = process.env.NEIS_HUB || "https://open.neis.go.kr/hub";

/** 학교 급식 알레르기 표시 번호(식품의약품안전처 고시 기준 19종) */
export const ALLERGENS: Record<number, string> = {
  1: "난류", 2: "우유", 3: "메밀", 4: "땅콩", 5: "대두", 6: "밀", 7: "고등어", 8: "게", 9: "새우", 10: "돼지고기",
  11: "복숭아", 12: "토마토", 13: "아황산류", 14: "호두", 15: "닭고기", 16: "쇠고기", 17: "오징어", 18: "조개류", 19: "잣",
};

export interface Dish {
  name: string;
  allergens: number[];
}
export interface Meal {
  date: string; // YYYY-MM-DD
  type: string; // 조식·중식·석식
  dishes: Dish[];
  calories: string | null;
  nutrition: string[];
}

/** "된장국 (5.6.13.)" · "닭강정*5.6.15." · "쌀밥" → { name, allergens } — 순수 함수 */
export function parseDish(raw: string): Dish {
  const text = raw.replace(/<[^>]+>/g, "").trim();
  // 알레르기 번호는 (5.6.13.) 처럼 괄호 안이거나, 5.6.13. 처럼 점으로 이어진 꼴일 때만(이름 속 숫자 "비타500"은 그대로)
  const m =
    /^(.*?)\s*\((\d{1,2}(?:\.\d{1,2})*\.?)\)\s*$/.exec(text) ??
    /^(.*?)[\s*#@]*((?:\d{1,2}\.)+(?:\d{1,2})?)$/.exec(text);
  if (m && m[1].trim()) {
    const nums = m[2].split(".").filter(Boolean).map(Number).filter((n) => n >= 1 && n <= 19);
    return { name: m[1].replace(/[*#@\s]+$/, "").trim(), allergens: [...new Set(nums)] };
  }
  return { name: text.replace(/[*#@]+$/, "").trim(), allergens: [] };
}

interface NeisRow {
  MLSV_YMD: string;
  MMEAL_SC_NM: string;
  DDISH_NM: string;
  CAL_INFO?: string;
  NTR_INFO?: string;
}

/** 나이스 응답 → Meal[] — 순수 함수. 자료가 없으면(INFO-200) 빈 배열. */
export function parseMealResponse(json: unknown): Meal[] {
  const rows = ((json as { mealServiceDietInfo?: { row?: NeisRow[] }[] }).mealServiceDietInfo ?? []).flatMap((x) => x.row ?? []);
  return rows
    .map((r) => ({
      date: `${r.MLSV_YMD.slice(0, 4)}-${r.MLSV_YMD.slice(4, 6)}-${r.MLSV_YMD.slice(6, 8)}`,
      type: r.MMEAL_SC_NM,
      dishes: r.DDISH_NM.split(/<br\s*\/?>/i).map(parseDish).filter((d) => d.name),
      calories: r.CAL_INFO?.trim() || null,
      nutrition: (r.NTR_INFO ?? "").split(/<br\s*\/?>/i).map((s) => s.trim()).filter(Boolean),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || order(a.type) - order(b.type));
}
const order = (t: string) => (t.includes("조") ? 0 : t.includes("중") ? 1 : 2);

/** 나이스 오류 코드 확인(INFO-000 정상, INFO-200 자료 없음) */
export function neisResult(json: unknown): { code: string; message: string } | null {
  const j = json as Record<string, unknown>;
  const direct = (j.RESULT as { CODE: string; MESSAGE: string } | undefined);
  if (direct) return { code: direct.CODE, message: direct.MESSAGE };
  for (const v of Object.values(j)) {
    if (Array.isArray(v)) {
      const head = (v[0] as { head?: { RESULT?: { CODE: string; MESSAGE: string } }[] })?.head;
      const r = head?.find((h) => h.RESULT)?.RESULT;
      if (r) return { code: r.CODE, message: r.MESSAGE };
    }
  }
  return null;
}

/** 이번 주 월요일 */
export function mondayOf(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0=일
  return addDays(date, day === 0 ? -6 : 1 - day);
}

const ymd = (d: string) => d.replace(/-/g, "");
const cache = new Map<string, { at: number; data: unknown }>();
const TTL = 6 * 3600_000;

async function neis(service: string, params: Record<string, string>): Promise<unknown> {
  const p = new URLSearchParams({ Type: "json", pIndex: "1", ...params });
  if (process.env.NEIS_API_KEY) p.set("KEY", process.env.NEIS_API_KEY);
  const url = `${HUB}/${service}?${p}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`[급식] 나이스 응답 ${res.status}`);
  const data = (await res.json()) as unknown;
  cache.set(url, { at: Date.now(), data });
  return data;
}

let schoolCodeCache: string | null = null;

/** 학교 코드: 설정에 있으면 그것, 없으면 학교 이름으로 한 번 찾아 기억 */
export async function schoolCode(): Promise<string> {
  if (schoolConfig.schoolCode) return schoolConfig.schoolCode;
  if (schoolCodeCache) return schoolCodeCache;
  const json = await neis("schoolInfo", { pSize: "10", ATPT_OFCDC_SC_CODE: schoolConfig.officeCode, SCHUL_NM: schoolConfig.name });
  const rows = ((json as { schoolInfo?: { row?: { SCHUL_NM: string; SD_SCHUL_CODE: string }[] }[] }).schoolInfo ?? []).flatMap((x) => x.row ?? []);
  const exact = rows.find((r) => r.SCHUL_NM === schoolConfig.name) ?? rows[0];
  if (!exact) throw new Error(`[급식] 나이스에서 "${schoolConfig.name}"을(를) 찾지 못했습니다. config/school.json 의 이름·교육청 코드를 확인하세요.`);
  schoolCodeCache = exact.SD_SCHUL_CODE;
  return schoolCodeCache;
}

/** from~to 기간 급식. 인증키가 없으면 나이스가 한 번에 주는 건수가 적어 하루씩 나눠 받습니다. */
export async function getMeals(from: string, to: string): Promise<Meal[]> {
  const code = await schoolCode();
  const base = { ATPT_OFCDC_SC_CODE: schoolConfig.officeCode, SD_SCHUL_CODE: code };
  const ranges: [string, string][] = [];
  if (process.env.NEIS_API_KEY) ranges.push([from, to]);
  else for (let d = from; d <= to; d = addDays(d, 1)) ranges.push([d, d]);
  const out: Meal[] = [];
  for (const [a, b] of ranges) {
    const json = await neis("mealServiceDietInfo", { ...base, pSize: process.env.NEIS_API_KEY ? "100" : "5", MLSV_FROM_YMD: ymd(a), MLSV_TO_YMD: ymd(b) });
    const r = neisResult(json);
    if (r && r.code !== "INFO-000" && r.code !== "INFO-200") throw new Error(`[급식] 나이스: ${r.message}`);
    out.push(...parseMealResponse(json));
  }
  return out;
}

/** 월~금. 토·일요일에는 다가오는 주를 보여 줍니다. */
export function weekRange(date: string = kstDate()): { from: string; to: string } {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const from = day === 0 ? addDays(date, 1) : day === 6 ? addDays(date, 2) : mondayOf(date);
  return { from, to: addDays(from, 4) };
}

export const SCHOOL = schoolConfig;
