import { beforeEach, describe, expect, it } from "vitest";
import { getStore, setStoreForTest } from "@/lib/data";
import { MemoryStore } from "@/lib/data/memory";
import { seedData } from "@/lib/data/seed";
import { approveBatch, runDue } from "@/lib/approval";
import { requestSampleCleanup, sampleStatus } from "@/lib/samples";

describe("예시 자료 정리", () => {
  beforeEach(() => setStoreForTest(new MemoryStore(seedData(new Date("2026-11-16T00:00:00Z")), "demo")));

  it("버튼만으로는 아무것도 옮기지 않고 A등급 요청만 만든다", async () => {
    const before = await sampleStatus();
    expect(before.remaining).toBeGreaterThan(0);
    const r = await requestSampleCleanup();
    expect(r.created).toBe(before.remaining);
    const store = getStore();
    expect((await store.list("tasks")).some((t) => t.sample && t.status === "trashed")).toBe(false);
    const reqs = (await store.list("approvals")).filter((a) => a.title.startsWith("휴지통 이동(예시 정리)"));
    expect(reqs.every((a) => a.grade === "A" && a.status === "pending" && a.kind === "move_to_trash")).toBe(true);
    // 예시 승인 대기 건은 반려되어 실행되지 않음
    expect((await store.list("approvals")).filter((a) => a.sample && a.status === "pending")).toHaveLength(0);
  });

  it("두 번 눌러도 요청이 겹치지 않는다", async () => {
    const first = await requestSampleCleanup();
    const second = await requestSampleCleanup();
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(first.created);
  });

  it("일괄 승인하면 휴지통으로 가고, 실제 자료는 그대로", async () => {
    const store = getStore();
    await store.insert("events", { id: "e_real", area: "personal", title: "진짜 일정", start: "2026-11-18T01:00:00Z", end: "2026-11-18T02:00:00Z", source: "google", status: "confirmed", hiddenUntil: null });
    await requestSampleCleanup();
    const ids = (await store.list("approvals")).filter((a) => a.status === "pending" && a.grade === "A").map((a) => a.id);
    await approveBatch(ids);
    await runDue(new Date(Date.now() + 60_000));
    const after = await sampleStatus();
    expect(after.remaining).toBe(0);
    expect((await store.get("events", "e_real"))?.status).toBe("confirmed");
  });
});
