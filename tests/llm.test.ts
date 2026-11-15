import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getStore, setStoreForTest } from "@/lib/data";
import { MemoryStore } from "@/lib/data/memory";
import { emptyData } from "@/lib/data/store";
import { callLLM } from "@/lib/llm";
import { costUsd, decideTier, monthSpend, summarizeUsage } from "@/lib/llm/budget";
import { parsePrompt, PromptFormatError } from "@/lib/llm/prompts";
import { redactPII } from "@/lib/privacy";
import type { LlmUsage } from "@/lib/types";

const rule = { monthlyBudgetUsd: 10, downgradeAt: 0.8, stopAt: 1 };

describe("예산 상한", () => {
  it("80% 미만이면 요청한 등급 그대로", () => {
    expect(decideTier("DEEP", 7.9, rule)).toMatchObject({ action: "call", tier: "DEEP", downgraded: false });
  });
  it("80%에서 한 등급 낮춤", () => {
    expect(decideTier("DEEP", 8, rule)).toMatchObject({ action: "call", tier: "MAIN", downgraded: true });
    expect(decideTier("MAIN", 9, rule)).toMatchObject({ tier: "FAST" });
    expect(decideTier("FAST", 9, rule)).toMatchObject({ tier: "FAST", downgraded: false });
  });
  it("100%에서 멈춤", () => {
    expect(decideTier("FAST", 10, rule).action).toBe("stop");
    expect(decideTier("FAST", 12, rule).action).toBe("stop");
  });
  it("비용 계산", () => {
    expect(costUsd(1_000_000, 500_000, 1, 5)).toBeCloseTo(3.5);
  });
  it("이번 달 것만 합산", () => {
    const u = (at: string, c: number): LlmUsage => ({
      id: at, at, purpose: "p", tier: "FAST", model: "m", inputTokens: 0, outputTokens: 0, costUsd: c, fallback: false, note: null,
    });
    const now = new Date("2026-11-15T03:00:00Z");
    expect(monthSpend([u("2026-11-01T00:00:00Z", 1), u("2026-10-31T10:00:00Z", 5)], now)).toBe(1);
    const s = summarizeUsage([u("2026-11-01T00:00:00Z", 1), u("2026-11-02T00:00:00Z", 3)], now);
    expect(s.totalUsd).toBe(4);
    expect(s.byDay).toHaveLength(2);
    expect(s.byPurpose[0].share).toBe(1);
  });
});

describe("callLLM 관문", () => {
  const saved = { ...process.env };
  beforeEach(() => setStoreForTest(new MemoryStore(emptyData(), "demo")));
  afterEach(() => {
    process.env = { ...saved };
  });

  it("키가 없으면 문장 틀로 채우고 기록을 남긴다", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const r = await callLLM({ purpose: "summarize", tier: "FAST", prompt: "summarize", vars: { text: "안녕" }, fallback: () => "틀" });
    expect(r).toMatchObject({ text: "틀", usedFallback: true });
    const usage = await getStore().list("llmUsage");
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ purpose: "summarize", fallback: true });
  });

  it("가짜 사용량 80%면 등급이 낮아진다", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await getStore().insert("llmUsage", {
      id: "x", at: new Date().toISOString(), purpose: "fake", tier: "DEEP", model: "m",
      inputTokens: 0, outputTokens: 0, costUsd: 8.5, fallback: false, note: null,
    });
    const r = await callLLM({ purpose: "summarize", tier: "DEEP", prompt: "summarize", vars: { text: "a" }, fallback: () => "틀" });
    expect(r.tier).toBe("MAIN");
  });

  it("가짜 사용량 100%면 키가 있어도 AI를 부르지 않고 멈춘다", async () => {
    process.env.ANTHROPIC_API_KEY = "test-not-real";
    process.env.MODEL_FAST = "test-model";
    await getStore().insert("llmUsage", {
      id: "x", at: new Date().toISOString(), purpose: "fake", tier: "FAST", model: "m",
      inputTokens: 0, outputTokens: 0, costUsd: 10, fallback: false, note: null,
    });
    const r = await callLLM({ purpose: "summarize", tier: "FAST", prompt: "summarize", vars: { text: "a" }, fallback: () => "틀" });
    expect(r.usedFallback).toBe(true);
    expect(r.note).toMatch(/예산 상한/);
  });
});

describe("지시문 파일", () => {
  it("## system 이나 ## user 절이 빠지면 오류", () => {
    expect(() => parsePrompt("## system\n안녕", "x.md")).toThrow(PromptFormatError);
    expect(() => parsePrompt("## user\n안녕", "x.md")).toThrow(/system/);
    expect(parsePrompt("# 제목\n## system\nS\n## user\nU")).toEqual({ system: "S", user: "U" });
  });
  it("prompts 폴더의 모든 파일이 형식을 지킨다", () => {
    const dir = path.join(process.cwd(), "prompts");
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".md"))) {
      expect(() => parsePrompt(fs.readFileSync(path.join(dir, f), "utf8"), f)).not.toThrow();
    }
  });
});

describe("개인정보 필터", () => {
  it("메일 주소·전화번호·주민번호를 가린다", () => {
    const r = redactPII("학부모 연락처 010-1234-5678, parent@mail.com, 02-345-6789, 900101-1234567");
    expect(r.text).not.toMatch(/010-1234-5678|parent@mail\.com|02-345-6789|900101/);
    expect(r.redacted).toBe(4);
  });
  it("날짜나 일반 숫자는 그대로 둔다", () => {
    expect(redactPII("2026-11-15 3교시 25명").text).toBe("2026-11-15 3교시 25명");
  });
});
