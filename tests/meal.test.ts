import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getMeals, mondayOf, neisResult, parseDish, parseMealResponse, weekRange } from "@/lib/meal";

const fixture = JSON.parse(fs.readFileSync("tests/fixtures/neis-meal.json", "utf8"));

describe("급식 · 메뉴 해석(순수 함수)", () => {
  it("메뉴 이름과 알레르기 번호를 나눔", () => {
    expect(parseDish("쇠고기미역국 (5.6.13.16.)")).toEqual({ name: "쇠고기미역국", allergens: [5, 6, 13, 16] });
    expect(parseDish("닭강정*5.6.12.15.")).toEqual({ name: "닭강정", allergens: [5, 6, 12, 15] });
    expect(parseDish("차조밥")).toEqual({ name: "차조밥", allergens: [] });
    expect(parseDish("요구르트 (2.)")).toEqual({ name: "요구르트", allergens: [2] });
    expect(parseDish("비타500")).toEqual({ name: "비타500", allergens: [] }); // 이름 속 숫자는 그대로
  });
  it("나이스 응답 → 날짜·끼니 순서로 정리", () => {
    const meals = parseMealResponse(fixture);
    expect(meals.map((m) => m.type)).toEqual(["중식", "석식"]);
    expect(meals[0]).toMatchObject({ date: "2026-11-16", calories: "812.3 Kcal" });
    expect(meals[0].dishes.map((d) => d.name)).toEqual(["차조밥", "쇠고기미역국", "닭강정", "배추김치"]);
    expect(neisResult(fixture)).toEqual({ code: "INFO-000", message: "정상 처리되었습니다." });
  });
  it("자료 없음(INFO-200)은 빈 목록", () => {
    const none = { RESULT: { CODE: "INFO-200", MESSAGE: "해당하는 데이터가 없습니다." } };
    expect(parseMealResponse(none)).toEqual([]);
    expect(neisResult(none)?.code).toBe("INFO-200");
  });
  it("주 계산: 월~금", () => {
    expect(mondayOf("2026-11-15")).toBe("2026-11-09"); // 일요일 → 그 주 월요일
    expect(mondayOf("2026-11-18")).toBe("2026-11-16");
    expect(weekRange("2026-11-18")).toEqual({ from: "2026-11-16", to: "2026-11-20" });
    // 주말에는 다가오는 주
    expect(weekRange("2026-11-15")).toEqual({ from: "2026-11-16", to: "2026-11-20" });
    expect(weekRange("2026-11-14")).toEqual({ from: "2026-11-16", to: "2026-11-20" });
  });
});

describe("급식 · 학교 찾기와 받아오기", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("학교 이름으로 코드를 찾은 뒤 급식을 받음(키 없으면 하루씩)", async () => {
    delete process.env.NEIS_API_KEY;
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const u = new URL(url);
      const body = u.pathname.endsWith("schoolInfo")
        ? { schoolInfo: [{ head: [] }, { row: [{ SCHUL_NM: "제천여자고등학교", SD_SCHUL_CODE: "8000000" }] }] }
        : u.searchParams.get("MLSV_FROM_YMD") === "20261116" ? fixture : { RESULT: { CODE: "INFO-200", MESSAGE: "없음" } };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const meals = await getMeals("2026-11-16", "2026-11-17");
    expect(meals).toHaveLength(2);
    expect(new URL(urls[0]).searchParams.get("SCHUL_NM")).toBe("제천여자고등학교");
    expect(new URL(urls[0]).searchParams.get("ATPT_OFCDC_SC_CODE")).toBe("M10");
    const mealUrls = urls.filter((x) => x.includes("mealServiceDietInfo"));
    expect(mealUrls).toHaveLength(2);
    expect(new URL(mealUrls[0]).searchParams.get("SD_SCHUL_CODE")).toBe("8000000");
  });
  it("나이스 오류는 사람이 읽을 문장으로", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ RESULT: { CODE: "ERROR-290", MESSAGE: "인증키가 유효하지 않습니다." } }), { status: 200 }));
    await expect(getMeals("2026-11-30", "2026-11-30")).rejects.toThrow(/인증키/);
  });
});
