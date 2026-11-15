import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { beforeEach, describe, expect, it } from "vitest";
import { dataDir, getStore, selectMode, setStoreForTest } from "@/lib/data";
import { LocalFileStore } from "@/lib/data/local";
import { MemoryStore } from "@/lib/data/memory";
import { seedData } from "@/lib/data/seed";
import { emptyData } from "@/lib/data/store";
import { defer } from "@/lib/defer";
import { areaStats, computeMetrics, executionRate } from "@/lib/metrics";
import { addDays, kstDate } from "@/lib/time";
import { buildTodayState } from "@/lib/today";
import type { Task } from "@/lib/types";

const today = "2026-11-16";
const task = (over: Partial<Task>): Task => ({
  id: Math.random().toString(36).slice(2), area: "class", title: "t", type: "task", status: "todo",
  priority: 2, due: null, plannedFor: today, createdAt: "2026-11-15T00:00:00Z", completedAt: null, ...over,
});

describe("지표 계산 (순수 함수)", () => {
  it("실행률 = 오늘 완료 ÷ 오늘 계획", () => {
    expect(executionRate(0, 0)).toBe(0);
    expect(executionRate(1, 3)).toBe(33);
    expect(executionRate(2, 2)).toBe(100);
  });
  it("오늘 지표", () => {
    const tasks = [
      task({}),
      task({ status: "done", completedAt: "2026-11-16T02:00:00Z" }),
      task({ due: "2026-11-14", plannedFor: null }), // 밀린 일
      task({ due: "2026-11-18", plannedFor: null }), // 마감 임박(2일 안)
      task({ status: "trashed" }), // 휴지통 — 세지 않음
      task({ status: "held" }), // 보류 — 계획에서 빠짐
    ];
    const m = computeMetrics({ tasks, messages: [], approvals: [] }, today);
    expect(m).toMatchObject({ planned: 2, done: 1, executionRate: 50, overdue: 1, dueSoon: 1, processed: 1 });
  });
  it("영역별 진행률", () => {
    const s = areaStats([task({}), task({ status: "done" }), task({ area: "duty" })], ["class", "duty", "growth"]);
    expect(s).toEqual([
      { code: "class", open: 1, done: 1, progress: 50 },
      { code: "duty", open: 1, done: 0, progress: 0 },
      { code: "growth", open: 0, done: 0, progress: 0 },
    ]);
  });
});

describe("오늘 화면 집계", () => {
  it("예시 데이터로 다섯 구역이 모두 채워진다", () => {
    const now = new Date();
    const d = seedData(now);
    const s = buildTodayState(d, now, "demo");
    expect(s.areaBoard).toHaveLength(6);
    expect(s.metrics.needsReply).toBe(2);
    expect(s.metrics.pendingApprovals).toBe(2);
    expect(s.metrics.overdue).toBe(1);
    expect(s.schedule.blocks).toHaveLength(3);
    expect(s.inbox.some((i) => i.kind === "reply" && i.canDraft)).toBe(true);
  });
});

describe("연장·보류", () => {
  beforeEach(() => setStoreForTest(new MemoryStore(seedData(), "demo")));

  it("과업 연장은 마감을 실제로 미루고 감사 로그에 남는다", async () => {
    const t = (await getStore().list("tasks")).find((x) => x.due && x.due < kstDate()) as Task;
    await defer("task", t.id, { type: "extend", days: 3 });
    const after = await getStore().get("tasks", t.id);
    expect(after?.due).toBe(addDays(kstDate(), 3));
    expect((await getStore().list("audit")).at(-1)?.action).toBe("연장 +3일");
  });

  it("메시지 연장은 그때까지 목록에서 숨긴다", async () => {
    const before = buildTodayState(
      { tasks: [], events: [], messages: await getStore().list("messages"), approvals: [] }, new Date(), "demo");
    const target = before.inbox.find((i) => i.kind === "reply")!;
    await defer("message", target.id, { type: "extend", days: 1 });
    const after = buildTodayState(
      { tasks: [], events: [], messages: await getStore().list("messages"), approvals: [] }, new Date(), "demo");
    expect(after.inbox.find((i) => i.id === target.id)).toBeUndefined();
    expect(after.metrics.needsReply).toBe(before.metrics.needsReply - 1);
  });
});

describe("저장 창구", () => {
  it("로컬 파일은 서버를 껐다 켜도 남는다", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ws-"));
    const file = path.join(dir, "store.json");
    const s1 = new LocalFileStore(file, () => emptyData());
    await s1.insert("tasks", task({ id: "keep", title: "남아 있어야 함" }));
    await s1.flush();
    const s2 = new LocalFileStore(file, () => emptyData()); // "재시작"
    expect((await s2.get("tasks", "keep"))?.title).toBe("남아 있어야 함");
    expect(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toHaveLength(0);
  });

  it("환경변수를 모두 지우면 로컬, 운영 키가 하나라도 빠지면 로컬", () => {
    expect(selectMode({})).toBe("local");
    expect(selectMode({ DEMO_MODE: "1" })).toBe("demo");
    expect(selectMode({ SUPABASE_URL: "x", SUPABASE_SERVICE_ROLE_KEY: "y" })).toBe("local");
    expect(selectMode({ SUPABASE_URL: "x", SUPABASE_SERVICE_ROLE_KEY: "y", OWNER_ID: "z" })).toBe("production");
  });

  it("개발 서버와 실사용 서버는 다른 자료 폴더", () => {
    expect(dataDir({ NODE_ENV: "development" })).toMatch(/data-dev$/);
    expect(dataDir({ NODE_ENV: "production" })).toMatch(/data$/);
  });

  it("schema.sql 의 모든 표에 RLS", () => {
    const sql = fs.readFileSync(path.join(process.cwd(), "supabase/schema.sql"), "utf8");
    const tables = [...sql.matchAll(/create table if not exists (\w+)/g)].map((m) => m[1]);
    const rls = sql.match(/array\[([^\]]+)\]/)![1];
    for (const t of tables) expect(rls).toContain(`'${t}'`);
    expect(sql).not.toMatch(/for delete/i);
  });
});

describe("안전 점검", () => {
  it("승인 없는 실행·영구 삭제·관문 우회 검색 결과 0건", () => {
    const out = execFileSync(process.execPath, ["scripts/audit-safety.mjs", "--json"], { encoding: "utf8" });
    const json = JSON.parse(out.slice(out.lastIndexOf('{"total"')));
    expect(json.total).toBe(0);
  });
});

