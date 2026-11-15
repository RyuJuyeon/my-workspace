import { describe, expect, it } from "vitest";
import { cleanEventInput } from "@/lib/events";
import { DEFAULT_AREAS, SettingsError, validateAreas, validateBlocks, validateDashboards } from "@/lib/settings";

describe("설정 편집 검사", () => {
  it("영역: 이름·색 고치기, 새 영역 추가, 기존 영역 빼기는 거절", () => {
    const next = validateAreas([...DEFAULT_AREAS.map((a) => (a.code === "class" ? { ...a, name: "수학 수업" } : a)), { name: "동아리", color: "#123456" }], DEFAULT_AREAS);
    expect(next.find((a) => a.code === "class")?.name).toBe("수학 수업");
    expect(next.at(-1)).toMatchObject({ name: "동아리", color: "#123456" });
    expect(next.at(-1)?.code).toMatch(/^area\d+$/);
    expect(() => validateAreas(DEFAULT_AREAS.slice(1), DEFAULT_AREAS)).toThrow(SettingsError);
    expect(() => validateAreas([{ ...DEFAULT_AREAS[0], name: "" }, ...DEFAULT_AREAS.slice(1)], DEFAULT_AREAS)).toThrow(/이름/);
  });
  it("시간대: 시각 형식·겹침 검사, 시작 순으로 정렬", () => {
    const b = validateBlocks([{ name: "오후", start: "13:30", end: "16:30" }, { name: "오전", start: "08:30", end: "12:30" }]);
    expect(b.map((x) => x.name)).toEqual(["오전", "오후"]);
    expect(() => validateBlocks([{ name: "a", start: "09:00", end: "08:00" }])).toThrow(/시각/);
    expect(() => validateBlocks([{ name: "a", start: "09:00", end: "11:00" }, { name: "b", start: "10:00", end: "12:00" }])).toThrow(/겹/);
    expect(() => validateBlocks([])).toThrow();
  });
  it("대시보드: https 만, 태그 쉼표 나누기, 새 분류 자동 추가", () => {
    const d = validateDashboards({ types: ["학교"], items: [{ name: "리로", url: "https://a.kr", type: "동아리", tags: "공지, 과제" as unknown as string[] }] });
    expect(d.items[0].tags).toEqual(["공지", "과제"]);
    expect(d.types).toEqual(["학교", "동아리"]);
    expect(() => validateDashboards({ items: [{ name: "x", url: "javascript:alert(1)" }] })).toThrow(/https/);
  });
});

describe("일정 직접 추가 검사", () => {
  const codes = new Set(["class", "duty"]);
  it("정상 입력은 한국 시각 ISO로", () => {
    const r = cleanEventInput({ title: "학부모 상담", date: "2026-11-17", start: "16:30", end: "17:00", area: "duty" }, codes);
    expect(r).toEqual({ title: "학부모 상담", area: "duty", start: "2026-11-17T07:30:00.000Z", end: "2026-11-17T08:00:00.000Z" });
  });
  it("끝 시각이 없으면 50분, 잘못된 입력은 문장으로", () => {
    const r = cleanEventInput({ title: "수업", date: "2026-11-17", start: "09:00" }, codes);
    expect("end" in r && r.end).toBe("2026-11-17T00:50:00.000Z");
    expect(cleanEventInput({ title: "", date: "2026-11-17", start: "09:00" }, codes)).toEqual({ error: "일정 제목을 입력하세요." });
    expect(cleanEventInput({ title: "a", date: "2026-11-17", start: "10:00", end: "09:00" }, codes)).toMatchObject({ error: expect.stringMatching(/끝/) });
  });
});
