import { beforeEach, describe, expect, it } from "vitest";
import { setStoreForTest, getStore } from "@/lib/data";
import { MemoryStore } from "@/lib/data/memory";
import { emptyData } from "@/lib/data/store";
import {
  acknowledge,
  approve,
  approveBatch,
  cancel,
  createApproval,
  editPending,
  reject,
  runDue,
} from "@/lib/approval";
import { checkExecutable } from "@/lib/approval/conditions";
import { executeApproval } from "@/lib/approval/execute";
import { payloadHash } from "@/lib/approval/hash";
import type { Approval, Task } from "@/lib/types";

const email = { to: "office@school.example", subject: "Re: 안내", body: "확인했습니다." };

function base(over: Partial<Approval> = {}): Approval {
  return {
    id: "a1",
    grade: "B",
    kind: "send_email",
    title: "t",
    reason: "r",
    payload: email,
    approvedHash: payloadHash(email),
    status: "approved",
    createdAt: "2026-11-15T00:00:00Z",
    decidedAt: "2026-11-15T00:00:00Z",
    executeAfter: "2026-11-15T00:00:30Z",
    executedAt: null,
    result: null,
    error: null,
    ...over,
  };
}

describe("실행 함수의 네 가지 조건 (순수 함수)", () => {
  const t = new Date("2026-11-15T01:00:00Z");
  it("모두 맞으면 실행 가능", () => expect(checkExecutable(base(), t)).toEqual({ ok: true }));
  it("1. 상태가 승인됨이 아니면 실행 안 함", () => {
    for (const status of ["pending", "rejected", "cancelled", "executed", "expired"] as const) {
      expect(checkExecutable(base({ status }), t).ok).toBe(false);
    }
  });
  it("2. 결정 시각이 없으면 실행 안 함", () => {
    expect(checkExecutable(base({ decidedAt: null }), t)).toMatchObject({ ok: false, code: "no_decision" });
  });
  it("3. 결정 후 24시간이 지나면 만료", () => {
    const later = new Date("2026-11-16T00:00:01Z");
    expect(checkExecutable(base(), later)).toMatchObject({ ok: false, code: "expired" });
  });
  it("4. 승인 뒤 내용이 바뀌면 지문 불일치", () => {
    const tampered = base({ payload: { ...email, to: "someone-else@evil.example" } });
    expect(checkExecutable(tampered, t)).toMatchObject({ ok: false, code: "hash_mismatch" });
  });
  it("메일 30초 취소 창 안에서는 아직 실행 안 함", () => {
    expect(checkExecutable(base(), new Date("2026-11-15T00:00:10Z"))).toMatchObject({ ok: false, code: "waiting" });
  });
  it("지문은 키 순서와 무관하고 한 글자만 달라도 바뀐다", () => {
    expect(payloadHash({ a: 1, b: "x" })).toBe(payloadHash({ b: "x", a: 1 }));
    expect(payloadHash({ a: 1, b: "x" })).not.toBe(payloadHash({ a: 1, b: "y" }));
  });
});

describe("승인 흐름 (저장소 포함)", () => {
  beforeEach(() => setStoreForTest(new MemoryStore(emptyData(), "demo")));

  it("승인하지 않은 건은 실행되지 않는다", async () => {
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    const r = await executeApproval(a.id, new Date(Date.now() + 3600_000));
    expect(r.executed).toBe(false);
    expect(await runDue(new Date(Date.now() + 3600_000))).toBe(0);
    expect((await getStore().get("approvals", a.id))?.status).toBe("pending");
  });

  it("받는 사람이 비어 있으면 승인할 수 없다", async () => {
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: { ...email, to: "" } });
    await expect(approve(a.id)).rejects.toThrow(/받는 사람/);
  });

  it("메일은 승인 뒤 30초 동안 취소할 수 있고, 취소하면 실행되지 않는다", async () => {
    const now = new Date();
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    await approve(a.id, now);
    expect(await runDue(new Date(now.getTime() + 5_000))).toBe(0); // 아직 취소 창
    await cancel(a.id, new Date(now.getTime() + 10_000));
    expect(await runDue(new Date(now.getTime() + 60_000))).toBe(0);
    expect((await getStore().get("approvals", a.id))?.status).toBe("cancelled");
  });

  it("30초가 지나면 실행되고 감사 로그에 남는다", async () => {
    const now = new Date();
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    await approve(a.id, now);
    expect(await runDue(new Date(now.getTime() + 31_000))).toBe(1);
    const after = await getStore().get("approvals", a.id);
    expect(after?.status).toBe("executed");
    expect(after?.result).toMatch(/모의 실행/); // 6단계 전에는 실제 발송 없음을 정직하게 표시
    const log = await getStore().list("audit");
    expect(log.some((e) => e.action.startsWith("실행") && e.actor === "시스템")).toBe(true);
    expect(log.some((e) => e.action === "승인" && e.actor === "사람")).toBe(true);
  });

  it("승인 후 내용을 고치면 실행되지 않는다", async () => {
    const now = new Date();
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    await approve(a.id, now);
    // 승인 뒤 누군가 저장소의 내용을 바꿈(정상 경로로는 승인 뒤 수정이 막혀 있음)
    await getStore().update("approvals", a.id, { payload: { ...email, body: "바뀐 본문" } });
    const r = await executeApproval(a.id, new Date(now.getTime() + 31_000));
    expect(r.executed).toBe(false);
    expect((await getStore().get("approvals", a.id))?.status).toBe("failed");
  });

  it("승인 뒤에는 정상 경로로도 내용을 고칠 수 없다", async () => {
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    await approve(a.id);
    await expect(editPending(a.id, { ...email, body: "x" })).rejects.toThrow();
  });

  it("승인 후 24시간이 지난 건은 만료되어 실행되지 않는다", async () => {
    const decided = new Date("2026-11-01T00:00:00Z");
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    await approve(a.id, decided);
    expect(await runDue(new Date("2026-11-02T00:00:31Z"))).toBe(0);
    expect((await getStore().get("approvals", a.id))?.status).toBe("expired");
  });

  it("C등급은 승인(실행)할 수 없고 확인만 된다", async () => {
    const a = await createApproval({ kind: "save_draft", grade: "C", title: "결재", reason: "r", payload: email });
    await expect(approve(a.id)).rejects.toThrow(/C등급/);
    await acknowledge(a.id);
    expect((await getStore().get("approvals", a.id))?.status).toBe("acknowledged");
  });

  it("일괄 승인은 A등급만", async () => {
    const task: Task = {
      id: "t1", area: "class", title: "치울 과업", type: "task", status: "todo", priority: 2,
      due: null, plannedFor: null, createdAt: new Date().toISOString(), completedAt: null,
    };
    await getStore().insert("tasks", task);
    const a = await createApproval({ kind: "move_to_trash", title: "휴지통", reason: "r", payload: { collection: "tasks", targetId: "t1", targetTitle: "치울 과업" } });
    const b = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    expect(a.grade).toBe("A");
    const r = await approveBatch([a.id, b.id]);
    expect(r.approved).toEqual([a.id]);
    expect(r.skipped[0].id).toBe(b.id);
    await runDue();
    // 휴지통 이동 = 상태만 바뀜, 자료는 남아 있음(복원 가능)
    const t = await getStore().get("tasks", "t1");
    expect(t?.status).toBe("trashed");
    expect((await getStore().list("fileRecords"))[0].action).toBe("trash");
  });

  it("반려한 건은 실행되지 않는다", async () => {
    const a = await createApproval({ kind: "send_email", title: "답장", reason: "r", payload: email });
    await reject(a.id);
    await expect(approve(a.id)).rejects.toThrow();
    expect(await runDue(new Date(Date.now() + 3600_000))).toBe(0);
  });
});
