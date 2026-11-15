// 실행 함수의 네 가지 조건 — 순수 함수. 하나라도 어긋나면 실행하지 않습니다.
import type { Approval } from "@/lib/types";
import { payloadHash } from "./hash";

export type CheckResult =
  | { ok: true }
  | { ok: false; code: "not_approved" | "no_decision" | "expired" | "hash_mismatch" | "waiting"; reason: string };

export function checkExecutable(a: Approval, now: Date, validHours = 24): CheckResult {
  // 조건 1. 상태가 "승인됨"
  if (a.status !== "approved") {
    return { ok: false, code: "not_approved", reason: `상태가 '승인됨'이 아님(${a.status})` };
  }
  // 조건 2. 결정 시각이 있음
  if (!a.decidedAt || Number.isNaN(Date.parse(a.decidedAt))) {
    return { ok: false, code: "no_decision", reason: "결정 시각이 없음" };
  }
  // 조건 3. 결정한 지 24시간 이내
  if (now.getTime() - Date.parse(a.decidedAt) > validHours * 3600_000) {
    return { ok: false, code: "expired", reason: `승인 후 ${validHours}시간이 지남 — 재승인 필요` };
  }
  // 조건 4. 승인 당시 내용과 실행 내용의 지문이 같음
  if (!a.approvedHash || a.approvedHash !== payloadHash(a.payload)) {
    return { ok: false, code: "hash_mismatch", reason: "승인 뒤 내용이 바뀜(지문 불일치) — 실행 중단" };
  }
  // (추가) 메일 30초 취소 창이 아직 열려 있음
  if (a.executeAfter && now.getTime() < Date.parse(a.executeAfter)) {
    return { ok: false, code: "waiting", reason: "취소 가능 시간 대기 중" };
  }
  return { ok: true };
}

/** 받는 사람 주소가 비었거나 형식이 아니면 승인 불가 */
export function recipientOk(to: string | undefined): boolean {
  return Boolean(to && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim()));
}
