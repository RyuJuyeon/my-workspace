// 개인정보 필터 — AI 입력에서 타인의 연락처를 지웁니다 (절대 규칙 4, 6장 원칙 4).
// callLLM 안에서 자동으로 적용되므로, 새 기능이 이 필터를 우회할 수 없습니다.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// 한국 전화번호: 010-1234-5678, 02-123-4567, 01012345678, +82 10 1234 5678
const PHONE = /(?:\+82[\s-]?)?0?1[016789][\s.-]?\d{3,4}[\s.-]?\d{4}|0\d{1,2}[\s.-]\d{3,4}[\s.-]\d{4}/g;
// 주민등록번호 형태
const RRN = /\d{6}[\s-]?[1-4]\d{6}/g;

export function redactPII(text: string): { text: string; redacted: number } {
  let count = 0;
  const out = text
    .replace(RRN, () => (count++, "[주민번호 가림]"))
    .replace(EMAIL, () => (count++, "[메일 주소 가림]"))
    .replace(PHONE, () => (count++, "[전화번호 가림]"));
  return { text: out, redacted: count };
}
