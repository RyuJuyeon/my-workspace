// 승인함의 상태 변경(만들기·승인·반려·취소·확인). 실제 실행은 execute.ts 의 executeApproval 만 합니다.
import approvalConfig from "@/config/approval.json";
import { audit, getStore, newId } from "@/lib/data";
import type { Approval, ApprovalKind, ApprovalPayload, EmailPayload, Grade } from "@/lib/types";
import { recipientOk } from "./conditions";
import { executeApproval } from "./execute";
import { payloadHash } from "./hash";

export class ApprovalError extends Error {}

export function defaultGrade(kind: ApprovalKind): Grade {
  return (approvalConfig.defaults as Record<ApprovalKind, Grade>)[kind] ?? "B";
}

export async function createApproval(input: {
  kind: ApprovalKind;
  title: string;
  reason: string;
  payload: ApprovalPayload;
  grade?: Grade;
}): Promise<Approval> {
  const a: Approval = {
    id: newId("a_"),
    grade: input.grade ?? defaultGrade(input.kind),
    kind: input.kind,
    title: input.title,
    reason: input.reason,
    payload: input.payload,
    approvedHash: null,
    status: "pending",
    createdAt: new Date().toISOString(),
    decidedAt: null,
    executeAfter: null,
    executedAt: null,
    result: null,
    error: null,
  };
  await getStore().insert("approvals", a);
  await audit("시스템", "승인 요청 만듦", a.title, `${a.grade}등급 · ${a.kind}`);
  return a;
}

async function mustGet(id: string): Promise<Approval> {
  const a = await getStore().get("approvals", id);
  if (!a) throw new ApprovalError("승인 건을 찾지 못했습니다.");
  return a;
}

/** 승인 전에만 받는 사람·제목·본문을 고칠 수 있습니다. */
export async function editPending(id: string, payload: ApprovalPayload): Promise<Approval> {
  const a = await mustGet(id);
  if (a.status !== "pending") throw new ApprovalError("승인 대기 상태에서만 고칠 수 있습니다.");
  const updated = await getStore().update("approvals", id, { payload });
  await audit("사람", "승인 전 내용 수정", a.title, "수정함");
  return updated as Approval;
}

export async function approve(id: string, now: Date = new Date()): Promise<Approval> {
  const a = await mustGet(id);
  if (a.status !== "pending") throw new ApprovalError("승인 대기 상태가 아닙니다.");
  if (a.grade === "C") {
    throw new ApprovalError("C등급은 앱에서 실행하지 않습니다. 원래 시스템에서 직접 처리하세요.");
  }
  if ((a.kind === "send_email" || a.kind === "save_draft") && !recipientOk((a.payload as EmailPayload).to)) {
    throw new ApprovalError("받는 사람 주소가 비어 있거나 형식이 맞지 않습니다.");
  }
  const delayMs = a.kind === "send_email" ? approvalConfig.sendCancelSeconds * 1000 : 0;
  const updated = await getStore().update("approvals", id, {
    status: "approved",
    decidedAt: now.toISOString(),
    approvedHash: payloadHash(a.payload),
    executeAfter: new Date(now.getTime() + delayMs).toISOString(),
    error: null,
  });
  await audit("사람", "승인", a.title, delayMs ? `${approvalConfig.sendCancelSeconds}초 뒤 실행(취소 가능)` : "승인함");
  return updated as Approval;
}

/** A등급만 일괄 승인됩니다. */
export async function approveBatch(ids: string[]): Promise<{ approved: string[]; skipped: { id: string; reason: string }[] }> {
  const approved: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of ids) {
    const a = await getStore().get("approvals", id);
    if (!a) {
      skipped.push({ id, reason: "없음" });
      continue;
    }
    if (a.grade !== "A") {
      skipped.push({ id, reason: `${a.grade}등급은 하나씩 승인` });
      continue;
    }
    try {
      await approve(id);
      approved.push(id);
    } catch (e) {
      skipped.push({ id, reason: e instanceof Error ? e.message : "오류" });
    }
  }
  return { approved, skipped };
}

export async function reject(id: string): Promise<void> {
  const a = await mustGet(id);
  if (a.status !== "pending") throw new ApprovalError("승인 대기 상태가 아닙니다.");
  await getStore().update("approvals", id, { status: "rejected", decidedAt: new Date().toISOString() });
  await audit("사람", "반려", a.title, "반려함");
}

/** 메일 발송 30초 취소 */
export async function cancel(id: string, now: Date = new Date()): Promise<void> {
  const a = await mustGet(id);
  if (a.status !== "approved" || !a.executeAfter || now.getTime() >= Date.parse(a.executeAfter)) {
    throw new ApprovalError("취소할 수 있는 시간이 지났습니다.");
  }
  await getStore().update("approvals", id, { status: "cancelled" });
  await audit("사람", "실행 취소", a.title, "취소 창 안에서 취소함");
}

/** C등급: 확인만 했다는 표시. 실행은 하지 않습니다. */
export async function acknowledge(id: string): Promise<void> {
  const a = await mustGet(id);
  if (a.grade !== "C" || a.status !== "pending") throw new ApprovalError("C등급 대기 건만 확인 처리합니다.");
  await getStore().update("approvals", id, { status: "acknowledged", decidedAt: new Date().toISOString() });
  await audit("사람", "확인(원 시스템에서 처리)", a.title, "앱에서는 실행하지 않음");
}

/** 승인됐고 실행 시각이 된 건을 실행 관문으로 넘깁니다. */
export async function runDue(now: Date = new Date()): Promise<number> {
  const list = await getStore().list("approvals");
  let n = 0;
  for (const a of list) {
    if (a.status === "approved" && (!a.executeAfter || Date.parse(a.executeAfter) <= now.getTime())) {
      const r = await executeApproval(a.id, now);
      if (r.executed) n++;
    }
  }
  return n;
}
