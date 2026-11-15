// 실행 관문 — 발송·삭제·확정은 오직 이 함수로만 실행됩니다 (절대 규칙 1).
import approvalConfig from "@/config/approval.json";
import { audit, getStore } from "@/lib/data";
import { runAction } from "./actions";
import { checkExecutable } from "./conditions";

export type ExecuteOutcome =
  | { executed: true; result: string }
  | { executed: false; reason: string };

const inFlight = new Set<string>();

export async function executeApproval(id: string, now: Date = new Date()): Promise<ExecuteOutcome> {
  if (inFlight.has(id)) return { executed: false, reason: "이미 실행 중" };
  inFlight.add(id);
  const store = getStore();
  try {
    const a = await store.get("approvals", id);
    if (!a) return { executed: false, reason: "승인 건 없음" };

    const check = checkExecutable(a, now, approvalConfig.approvalValidHours);
    if (!check.ok) {
      if (check.code === "expired") {
        await store.update("approvals", id, { status: "expired", error: check.reason });
        await audit("시스템", "실행 거부(만료)", a.title, check.reason);
      } else if (check.code === "hash_mismatch") {
        await store.update("approvals", id, { status: "failed", error: check.reason });
        await audit("시스템", "실행 거부(내용 변경)", a.title, check.reason);
      }
      return { executed: false, reason: check.reason };
    }

    try {
      const result = await runAction(a);
      await store.update("approvals", id, {
        status: "executed",
        executedAt: new Date().toISOString(),
        result,
        error: null,
      });
      await audit("시스템", `실행(${a.kind})`, a.title, result);
      return { executed: true, result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "알 수 없는 오류";
      await store.update("approvals", id, { status: "failed", error: msg });
      await audit("시스템", `실행 실패(${a.kind})`, a.title, msg);
      return { executed: false, reason: msg };
    }
  } finally {
    inFlight.delete(id);
  }
}
