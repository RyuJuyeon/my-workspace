import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { getStore, setStoreForTest } from "@/lib/data";
import { MemoryStore } from "@/lib/data/memory";
import { emptyData } from "@/lib/data/store";
import { classifyByRules, isSensitive, judgeNeedsReply, parseFrom, type Rules } from "@/lib/ingest/classify";
import { ingestEvents, ingestMessages, normalizeMessage, purgeOldMessages, type RawMessage } from "@/lib/ingest/pipeline";
import { decrypt, encrypt, maskAccount, sign, verify } from "@/lib/crypto";
import { makeSession, readSession } from "@/lib/auth";
import { isDue, JOBS, runJob } from "@/lib/jobs";
import { newOrder, resumeOrders, runOrder, submitOrder } from "@/lib/team/pipeline";
import { safeName, uniquePath } from "@/lib/team/output";
import { extractConcepts, links, runClustering, stripJosa, type NoteInput } from "@/lib/notes/cluster";
import { exportNotes, initVault, writeDailyLog } from "@/lib/vault";
import { groupDashboards, safeUrl } from "@/lib/dashboards";
import { GET as cronGET } from "@/app/api/cron/[job]/route";
import { proxy } from "@/proxy";
import { addDays, kstDate } from "@/lib/time";

const saved = { ...process.env };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ws6-"));
beforeEach(() => {
  process.env = { ...saved, ENCRYPTION_KEY: "test-key-0123456789abcdef", CRON_SECRET: "cron-secret-for-test" };
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ALLOWED_EMAIL;
  delete process.env.GOOGLE_CLIENT_ID;
  setStoreForTest(new MemoryStore(emptyData(), "demo"));
});
afterEach(() => {
  process.env = { ...saved };
});

// ── 6단계 ──────────────────────────────────────
const rules: Rules = {
  senders: { "boss@school.kr": "duty" },
  domains: { "neti.go.kr": "growth" },
  subjectKeywords: [{ area: "class", words: ["수행평가"] }],
  calendarDefault: "personal",
  default: "duty",
  needsReply: { keywords: ["회신"], ignoreSenders: ["noreply"], ignoreLabels: ["CATEGORY_PROMOTIONS"] },
  sensitive: { keywords: ["생활기록부"] },
};

describe("6단계 · 규칙 분류", () => {
  it("보낸 이 정확 일치 → 도메인 → 제목 낱말 순서", () => {
    expect(classifyByRules({ fromEmail: "boss@school.kr", subject: "수행평가" }, rules)).toEqual({ area: "duty", by: "sender" });
    expect(classifyByRules({ fromEmail: "a@mail.neti.go.kr", subject: "수행평가" }, rules)).toEqual({ area: "growth", by: "domain" });
    expect(classifyByRules({ fromEmail: "x@y.com", subject: "2학년 수행평가 안내" }, rules)).toEqual({ area: "class", by: "keyword" });
    expect(classifyByRules({ fromEmail: "x@y.com", subject: "안녕하세요" }, rules)).toBeNull();
  });
  it("회신 필요: 낱말 있으면 true, noreply·광고함은 false", () => {
    expect(judgeNeedsReply({ fromEmail: "a@b.com", subject: "금요일까지 회신 바랍니다" }, rules)).toBe(true);
    expect(judgeNeedsReply({ fromEmail: "noreply@b.com", subject: "회신" }, rules)).toBe(false);
    expect(judgeNeedsReply({ fromEmail: "a@b.com", subject: "회신", labels: ["CATEGORY_PROMOTIONS"] }, rules)).toBe(false);
  });
  it("민감 낱말·보낸 이 해석", () => {
    expect(isSensitive("생활기록부 정정 요청", rules)).toBe(true);
    expect(parseFrom('"교무부" <office@school.kr>')).toEqual({ name: "교무부", email: "office@school.kr" });
    expect(parseFrom("a@b.com")).toEqual({ name: "a", email: "a@b.com" });
  });
});

describe("6단계 · 공통 수집 순서", () => {
  const raw = (over: Partial<RawMessage> = {}): RawMessage => ({
    source: "gmail", externalId: "x1", channel: "mail", from: "교무부 <office@school.kr>",
    subject: "협의회 자료 회신 요청", preview: `${"가".repeat(300)} 연락처 010-1234-5678`, receivedAt: new Date().toISOString(), ...over,
  });
  it("본문 대신 200자 요약, 연락처 가림, 7일 뒤 지울 날짜", () => {
    const { message } = normalizeMessage(raw({ preview: "자료는 010-1234-5678 로 문의. 금요일까지 회신 부탁드립니다." }));
    expect(message.summary.length).toBeLessThanOrEqual(200);
    expect(message.summary).not.toContain("010-1234-5678");
    expect(message.purgeAt).toBe(addDays(kstDate(), 7));
    expect(message.needsReply).toBe(true);
    expect(message.area).toBe("duty"); // 제목 낱말 '협의회'
    expect(normalizeMessage(raw()).message.summary.length).toBe(200);
  });
  it("같은 메일은 두 번 저장하지 않음, AI 키가 없어도 저장", async () => {
    const r1 = await ingestMessages([raw(), raw({ externalId: "x2", subject: "안녕하세요", preview: "인사" })]);
    const r2 = await ingestMessages([raw()]);
    expect(r1.saved).toBe(2);
    expect(r2.saved).toBe(0);
    expect((await getStore().list("messages")).length).toBe(2);
  });
  it("일정은 같은 외부 일정이면 고쳐 씀", async () => {
    const ev = { source: "google", externalId: "e1", calendarId: "c", title: "협의회", start: "2026-11-16T06:00:00Z", end: "2026-11-16T07:00:00Z" };
    expect(await ingestEvents([ev])).toEqual({ saved: 1, updated: 0 });
    expect(await ingestEvents([{ ...ev, title: "협의회(장소 변경)" }])).toEqual({ saved: 0, updated: 1 });
  });
  it("7일 지난 메시지는 요약을 지우되 행은 남김(영구 삭제 없음)", async () => {
    await ingestMessages([raw()]);
    const n = await purgeOldMessages(new Date(Date.now() + 9 * 86_400_000));
    const m = (await getStore().list("messages"))[0];
    expect(n).toBe(1);
    expect(m.status).toBe("trashed");
    expect(m.summary).not.toContain("가가가");
    expect(m.replyTo).toBeNull();
  });
});

describe("6·10단계 · 암호화·세션", () => {
  it("토큰 암호화 왕복, 변조하면 실패", () => {
    const e = encrypt('{"access_token":"abc"}');
    expect(e).not.toContain("abc");
    expect(decrypt(e)).toBe('{"access_token":"abc"}');
    const parts = e.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });
  it("서명 검증·계정 가리기", () => {
    const t = sign({ a: 1 });
    expect(verify<{ a: number }>(t)).toEqual({ a: 1 });
    expect(verify(t.replace(/.$/, t.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(maskAccount("teacher@gmail.com")).toBe("te*****@gmail.com");
  });
  it("세션: 만료·허용 안 된 계정은 거절", () => {
    process.env.ALLOWED_EMAIL = "me@gmail.com";
    expect(readSession(makeSession("me@gmail.com"))).toEqual({ email: "me@gmail.com" });
    expect(readSession(makeSession("other@gmail.com"))).toBeNull();
    expect(readSession(sign({ email: "me@gmail.com", exp: Date.now() - 1 }))).toBeNull();
  });
});

describe("6단계 · 예약 작업 문", () => {
  const ctx = (job: string) => ({ params: Promise.resolve({ job }) }) as never;
  it("비밀 토큰 없이·틀리게 열면 거절", async () => {
    expect((await cronGET(new Request("http://x/api/cron/backup"), ctx("backup"))).status).toBe(401);
    expect((await cronGET(new Request("http://x", { headers: { authorization: "Bearer wrong" } }), ctx("backup"))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await cronGET(new Request("http://x", { headers: { authorization: "Bearer " } }), ctx("backup"))).status).toBe(401);
  });
  it("맞는 토큰이면 실행, 연동 안 된 작업은 오류 없이 건너뜀", async () => {
    const res = await cronGET(new Request("http://x", { headers: { authorization: "Bearer cron-secret-for-test" } }), ctx("sync-google"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "skipped" });
  });
  it("주기 판정(한국 시각)·같은 분 두 번 실행 안 함", async () => {
    const job = JOBS.find((j) => j.name === "purge-messages")!;
    expect(isDue(job, new Date("2026-11-15T18:10:00Z"))).toBe(true); // KST 03:10
    expect(isDue(job, new Date("2026-11-15T18:11:00Z"))).toBe(false);
    const now = new Date("2026-11-15T18:10:00Z");
    expect((await runJob("purge-messages", now)).status).toBe("ok");
    expect(await runJob("purge-messages", now)).toMatchObject({ status: "skipped" });
  });
});

// ── 7단계 ──────────────────────────────────────
describe("7단계 · AI 팀 파이프라인(키 없이 문장 틀)", () => {
  it("한 줄 지시 → 8단계 → 워드 문서 3개 + md 원본, 같은 폴더에 2판", async () => {
    process.env.OUTPUT_DIR = tmp();
    const o = newOrder("2학년 수행평가 안내문 초안");
    await getStore().insert("orders", o);
    const done = await runOrder(o.id);
    expect(done?.status).toBe("reported");
    expect(done?.steps.every((s) => s.status === "done" && s.by)).toBe(true);
    expect(done?.area).toBe("class");
    expect(done?.outputFiles).toHaveLength(3);
    for (const f of done!.outputFiles) {
      expect(fs.readFileSync(f).subarray(0, 2).toString()).toBe("PK"); // 워드(docx)는 zip
      expect(path.basename(f)).toMatch(/^\d{6}_01_/);
    }
    expect(fs.readdirSync(path.join(done!.outputFolder!, "md"))).toHaveLength(3);

    const v2 = newOrder(o.instruction, { parent: done!, feedback: "분량을 줄여 주세요" });
    await getStore().insert("orders", v2);
    const r2 = await runOrder(v2.id);
    expect(r2?.revision).toBe(2);
    expect(r2?.outputFolder).toBe(done?.outputFolder);
    expect(r2?.outputFiles.every((f) => /_02_/.test(path.basename(f)))).toBe(true);
  });
  it("서버가 재시작돼도 멈춘 단계부터 이어감", async () => {
    process.env.OUTPUT_DIR = tmp();
    const o = newOrder("회의록 정리");
    o.status = "running";
    o.steps[0] = { ...o.steps[0], status: "done", by: "한결", output: "duty\n회의록\n- 목적", at: new Date().toISOString() };
    o.steps[1] = { ...o.steps[1], status: "running", by: "민준" };
    await getStore().insert("orders", o);
    expect(await resumeOrders()).toBe(1);
    const r = await getStore().get("orders", o.id);
    expect(r?.status).toBe("reported");
    expect(r?.steps[0].output).toBe("duty\n회의록\n- 목적"); // 끝난 단계는 다시 안 함
  });
  it("같은 이름은 덮어쓰지 않고 번호, 파일 이름 정리", () => {
    const d = tmp();
    const f = path.join(d, "a.docx");
    fs.writeFileSync(f, "x");
    expect(path.basename(uniquePath(f))).toBe("a (2).docx");
    expect(safeName('안내문: 2/3 "초안"?')).toBe("안내문 2 3 초안");
  });
  it("모든 구성원 지시문에 공통 규칙(발송·결재·삭제 금지)", () => {
    const team = JSON.parse(fs.readFileSync("config/team.json", "utf8"));
    expect(team.commonRules.join(" ")).toMatch(/발송·결재·삭제/);
    for (const f of fs.readdirSync("prompts/team")) {
      expect(fs.readFileSync(path.join("prompts/team", f), "utf8")).toContain("{{commonRules}}");
    }
  });
  it("접수는 즉시 '접수됨'으로 저장", async () => {
    process.env.VERCEL = "1"; // 클라우드: 접수만
    const o = await submitOrder(newOrder("가정통신문"));
    expect((await getStore().get("orders", o.id))?.status).toBe("received");
  });
});

// ── 8단계 ──────────────────────────────────────
describe("8단계 · 유목화(순수 함수)", () => {
  const n = (id: string, title: string, body: string): NoteInput => ({ id, title, body, concepts: extractConcepts(title, body) });
  const notes = [
    n("1", "수행평가 루브릭", "수행평가 채점 기준과 루브릭 설계"),
    n("2", "루브릭 예시", "수행평가 루브릭 예시 모음과 채점"),
    n("3", "학급 상담", "학부모 상담 일정과 학급 운영"),
    n("4", "상담 기록 방법", "학급 상담 기록과 학부모 소통"),
    n("5", "AI 수업", "인공지능 활용 수업 아이디어"),
  ];
  it("조사를 떼고 개념을 뽑음", () => {
    expect(stripJosa("루브릭을")).toBe("루브릭");
    expect(stripJosa("학부모에게")).toBe("학부모");
    expect(extractConcepts("수행평가를 위한", "수행평가의 기준")).toContain("수행평가");
    // 명사 끝 글자를 조사로 착각하지 않음
    expect(extractConcepts("수행평가 계획", "부서 회의 일정")).toEqual(expect.arrayContaining(["수행평가", "회의"]));
    expect(extractConcepts("수행평가 계획", "부서 회의 일정")).not.toContain("수행평");
    // 같은 글에 조사 없는 형태가 있으면 한 글자 조사도 뗌
    expect(extractConcepts("상담 기록", "상담이 많은 주간, 상담의 원칙")).not.toContain("상담이");
    expect(links("참고 [[루브릭 예시]] 와 [[상담]]")).toEqual(["루브릭 예시", "상담"]);
  });
  it("비슷한 것끼리 묶이고, 같은 데이터로 두 번 돌려도 이름·색이 같음", () => {
    const a = runClustering(notes);
    expect(a.clusters).toHaveLength(2);
    const b = runClustering(notes, a.clusters);
    expect(b.clusters.map((c) => [c.id, c.name, c.color])).toEqual(a.clusters.map((c) => [c.id, c.name, c.color]));
    const c = runClustering(notes, []); // 이전 결과 없이도 같은 결과(결정적)
    expect(c.clusters.map((x) => x.name)).toEqual(a.clusters.map((x) => x.name));
  });
  it("노트가 늘어도 기존 묶음의 이름·색은 유지(안정화)", () => {
    const a = runClustering(notes);
    const more = [...notes, n("6", "루브릭 피드백", "수행평가 루브릭 피드백 방법")];
    const b = runClustering(more, a.clusters);
    const rub = a.clusters.find((c) => c.noteIds.includes("1"))!;
    const rub2 = b.clusters.find((c) => c.noteIds.includes("1"))!;
    expect([rub2.id, rub2.name, rub2.color]).toEqual([rub.id, rub.name, rub.color]);
    expect(rub2.noteIds).toContain("6");
  });
});

describe("8단계 · 두뇌 볼트", () => {
  it("초기화를 두 번 해도 기존 파일 유지", () => {
    const d = tmp();
    const first = initVault(d);
    expect(first.created).toContain("00_색인.md");
    fs.writeFileSync(path.join(d, "00_색인.md"), "내가 고친 색인");
    const second = initVault(d);
    expect(second.created).toHaveLength(0);
    expect(fs.readFileSync(path.join(d, "00_색인.md"), "utf8")).toBe("내가 고친 색인");
  });
  it("노트 내보내기는 머리말(종류·영역·상태·태그·출처·수정일) 포함", () => {
    const d = tmp();
    const now = new Date().toISOString();
    exportNotes([{ id: "n1", title: "루브릭", kind: "노트", area: "class", concepts: ["루브릭"], cluster: null, aiLocked: false, body: "본문", status: "active", createdAt: now, updatedAt: now }], d);
    const md = fs.readFileSync(path.join(d, "지식", "n1.md"), "utf8");
    for (const k of ["종류", "영역", "상태", "태그", "출처", "수정일"]) expect(md).toContain(`${k}:`);
  });
  it("하루 기록은 이미 있으면 덮어쓰지 않음", async () => {
    const d = tmp();
    process.env.VAULT_DIR = d;
    initVault(d);
    expect((await writeDailyLog("2026-11-15")).status).toBe("ok");
    fs.writeFileSync(path.join(d, "하루기록", "2026-11-15.md"), "메모 추가");
    expect((await writeDailyLog("2026-11-15")).status).toBe("skipped");
    expect(fs.readFileSync(path.join(d, "하루기록", "2026-11-15.md"), "utf8")).toBe("메모 추가");
  });
});

// ── 9·10단계 ───────────────────────────────────
describe("9단계 · 대시보드 모음", () => {
  it("https 주소만 허용", () => {
    expect(safeUrl("https://www.neis.go.kr")).toBe("https://www.neis.go.kr/");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("http://plain.example")).toBeNull();
    expect(safeUrl("")).toBeNull();
  });
  it("유형별로 묶임", () => {
    const g = groupDashboards([{ name: "a", url: "https://a.kr", type: "수업", tags: [], embed: false }], ["업무", "수업"]);
    expect(g).toEqual([{ type: "수업", items: [{ name: "a", url: "https://a.kr/", type: "수업", tags: [], embed: false }] }]);
  });
});

describe("10단계 · 접근 통제(proxy)", () => {
  it("ALLOWED_EMAIL 이 없으면 통과(내 PC 전용)", () => {
    const r = proxy(new NextRequest("http://localhost:3000/today"));
    expect(r.headers.get("x-middleware-next")).toBe("1");
  });
  it("있으면 로그인 없이 화면은 /login 으로, API는 401", async () => {
    process.env.ALLOWED_EMAIL = "me@gmail.com";
    const page = proxy(new NextRequest("http://localhost:3000/today"));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toContain("/login");
    const api = proxy(new NextRequest("http://localhost:3000/api/state/today"));
    expect(api.status).toBe(401);
    const open = proxy(new NextRequest("http://localhost:3000/api/health"));
    expect(open.headers.get("x-middleware-next")).toBe("1");
    const withCookie = new NextRequest("http://localhost:3000/today", { headers: { cookie: `ws_session=${makeSession("me@gmail.com")}` } });
    expect(proxy(withCookie).headers.get("x-middleware-next")).toBe("1");
  });
});
