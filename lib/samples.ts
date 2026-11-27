// 예시 데이터([예시]) 정리.
// 바로 지우지 않습니다: 예시 항목마다 A등급 '휴지통 이동' 승인 요청을 만들고,
// 사람이 승인함에서 일괄 승인해야 실제로 옮겨집니다(절대 규칙 1·2, 영구 삭제 없음).
import { createApproval, reject } from "@/lib/approval";
import { getStore } from "@/lib/data";
import type { TrashPayload } from "@/lib/types";

type Col = TrashPayload["collection"];

interface Target {
  collection: Col;
  id: string;
  title: string;
}

async function pendingTrashTargets(): Promise<Set<string>> {
  const approvals = await getStore().list("approvals");
  const set = new Set<string>();
  for (const a of approvals) {
    if (a.kind === "move_to_trash" && (a.status === "pending" || a.status === "approved")) {
      const p = a.payload as TrashPayload;
      set.add(`${p.collection}:${p.targetId}`);
    }
  }
  return set;
}

async function sampleTargets(): Promise<Target[]> {
  const store = getStore();
  const out: Target[] = [];
  for (const t of await store.list("tasks")) {
    if (t.sample && t.status !== "trashed") out.push({ collection: "tasks", id: t.id, title: t.title });
  }
  for (const e of await store.list("events")) {
    if (e.sample && e.status !== "trashed") out.push({ collection: "events", id: e.id, title: e.title });
  }
  for (const m of await store.list("messages")) {
    if (m.sample && m.status !== "trashed") out.push({ collection: "messages", id: m.id, title: m.subject });
  }
  return out;
}

export interface SampleStatus {
  remaining: number; // 아직 휴지통에 가지 않은 예시 항목
  requested: number; // 그중 이미 승인 요청이 있는 것
  sampleApprovals: number; // 대기 중인 예시 승인 건
}

export async function sampleStatus(): Promise<SampleStatus> {
  const targets = await sampleTargets();
  const pending = await pendingTrashTargets();
  const approvals = await getStore().list("approvals");
  return {
    remaining: targets.length,
    requested: targets.filter((t) => pending.has(`${t.collection}:${t.id}`)).length,
    sampleApprovals: approvals.filter((a) => a.sample && a.status === "pending").length,
  };
}

/** 예시 항목마다 휴지통 이동 요청을 만들고, 대기 중인 예시 승인 건은 반려합니다. */
export async function requestSampleCleanup(): Promise<{ created: number; skipped: number; rejected: number }> {
  const targets = await sampleTargets();
  const pending = await pendingTrashTargets();
  let created = 0;
  let skipped = 0;
  for (const t of targets) {
    if (pending.has(`${t.collection}:${t.id}`)) {
      skipped++;
      continue;
    }
    await createApproval({
      kind: "move_to_trash",
      grade: "A",
      title: `휴지통 이동(예시 정리): ${t.title}`,
      reason: "연습용 예시 데이터 정리. 영구 삭제가 아니며 복원할 수 있습니다.",
      payload: { collection: t.collection, targetId: t.id, targetTitle: t.title },
    });
    created++;
  }
  // 예시로 들어 있던 승인 대기 건은 실행하지 않고 반려(아무것도 바뀌지 않음).
  let rejected = 0;
  for (const a of await getStore().list("approvals")) {
    if (a.sample && a.status === "pending") {
      await reject(a.id);
      rejected++;
    }
  }
  return { created, skipped, rejected };
}
