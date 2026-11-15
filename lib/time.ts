// 한국 시각(UTC+9) 기준 날짜 계산. 순수 함수만 둡니다.

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** ISO 시각 → 한국 날짜 YYYY-MM-DD */
export function kstDate(at: Date | string = new Date()): string {
  const d = typeof at === "string" ? new Date(at) : at;
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** ISO 시각 → 한국 시각 HH:MM */
export function kstTime(at: Date | string): string {
  const d = typeof at === "string" ? new Date(at) : at;
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().slice(11, 16);
}

/** YYYY-MM-DD 에 n일 더하기 */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 두 날짜 차이(b - a, 일) */
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** 한국 날짜 + HH:MM → ISO */
export function kstToIso(date: string, hhmm: string): string {
  return new Date(Date.parse(`${date}T${hhmm}:00+09:00`)).toISOString();
}

/** 이번 달 키 YYYY-MM (한국 기준) */
export function kstMonth(at: Date | string = new Date()): string {
  return kstDate(at).slice(0, 7);
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
export function kstWeekday(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}
