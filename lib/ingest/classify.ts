// 규칙 분류 — 순수 함수. 규칙을 먼저, AI는 나중에(가이드 3.4 TIP).
import rulesConfig from "@/config/rules.json";

export interface Rules {
  senders: Record<string, string>;
  domains: Record<string, string>;
  subjectKeywords: { area: string; words: string[] }[];
  calendarDefault: string;
  default: string;
  needsReply: { keywords: string[]; ignoreSenders: string[]; ignoreLabels: string[] };
  sensitive: { keywords: string[] };
}

export const RULES = rulesConfig as unknown as Rules;

export type ClassifyResult = { area: string; by: "sender" | "domain" | "keyword" } | null;

/** 보낸 이 정확 일치 → 도메인 → 제목 낱말. 못 정하면 null(→ AI 또는 기본값). */
export function classifyByRules(
  input: { fromEmail?: string | null; subject: string; text?: string },
  rules: Rules = RULES,
): ClassifyResult {
  const email = (input.fromEmail ?? "").toLowerCase().trim();
  if (email && rules.senders[email]) return { area: rules.senders[email], by: "sender" };
  const domain = email.split("@")[1];
  if (domain) {
    for (const [d, area] of Object.entries(rules.domains)) {
      if (domain === d || domain.endsWith(`.${d}`)) return { area, by: "domain" };
    }
  }
  const hay = `${input.subject} ${input.text ?? ""}`.toLowerCase();
  for (const k of rules.subjectKeywords) {
    if (k.words.some((w) => hay.includes(w.toLowerCase()))) return { area: k.area, by: "keyword" };
  }
  return null;
}

/** 회신 필요 판정 */
export function judgeNeedsReply(
  input: { fromEmail?: string | null; subject: string; text?: string; labels?: string[] },
  rules: Rules = RULES,
): boolean {
  const email = (input.fromEmail ?? "").toLowerCase();
  if (!email) return false;
  if (rules.needsReply.ignoreSenders.some((s) => email.includes(s))) return false;
  if ((input.labels ?? []).some((l) => rules.needsReply.ignoreLabels.includes(l))) return false;
  const hay = `${input.subject} ${input.text ?? ""}`;
  return rules.needsReply.keywords.some((k) => hay.includes(k));
}

export function isSensitive(text: string, rules: Rules = RULES): boolean {
  return rules.sensitive.keywords.some((k) => text.includes(k));
}

/** "홍길동 <a@b.com>" → { name, email } */
export function parseFrom(from: string): { name: string; email: string | null } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  if (m) return { name: m[1].trim() || m[2].split("@")[0], email: m[2].trim().toLowerCase() };
  const e = from.trim();
  if (/^[^\s@]+@[^\s@]+$/.test(e)) return { name: e.split("@")[0], email: e.toLowerCase() };
  return { name: e || "(알 수 없음)", email: null };
}
