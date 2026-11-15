// 업무 지시 처리 순서(PROMPT 7-B)
// 접수(총괄비서) → 팀 회의(팀장) → 자료 조사(팀원) → 작업(팀원) → 교차 검토(팀장)
// → 보완·통합(팀원) → 총괄 검토(총괄비서) → 보고(총괄비서) → 결과물 저장 → 사람 검토
// 단계마다 결과를 저장하므로 서버가 재시작돼도 멈춘 단계부터 이어집니다.
import teamConfig from "@/config/team.json";
import { audit, getStore, newId } from "@/lib/data";
import { classifyByRules, RULES } from "@/lib/ingest/classify";
import { callLLM } from "@/lib/llm";
import { getAreas } from "@/lib/settings";
import type { Order, OrderStep, OrderStepName, Tier } from "@/lib/types";
import { saveOrderOutputs } from "./output";

interface Member {
  name: string;
  role: string;
  expertise: string;
  tone: string;
}
interface Team {
  lead: Member;
  members: Member[];
}
const TEAMS = teamConfig.teams as Record<string, Team>;
const CHIEF = teamConfig.chief as Member;

export const STEP_ORDER: OrderStepName[] = ["intake", "meeting", "research", "work", "review", "integrate", "final", "report"];
export const STEP_LABEL: Record<OrderStepName, string> = {
  intake: "접수",
  meeting: "팀 회의",
  research: "자료 조사",
  work: "작업",
  review: "교차 검토",
  integrate: "보완·통합",
  final: "총괄 검토",
  report: "보고",
};

function teamOf(area: string | null): Team {
  return TEAMS[area ?? ""] ?? TEAMS[RULES.default] ?? Object.values(TEAMS)[0];
}

/** 단계별 담당자 */
export function assignee(step: OrderStepName, area: string | null): Member {
  const t = teamOf(area);
  if (step === "intake" || step === "final" || step === "report") return CHIEF;
  if (step === "meeting" || step === "review") return t.lead;
  return t.members[0] ?? t.lead;
}

function persona(m: Member) {
  return {
    name: m.name,
    role: m.role,
    expertise: m.expertise,
    tone: m.tone,
    commonRules: teamConfig.commonRules.map((r) => `- ${r}`).join("\n"),
  };
}

function step(o: Order, name: OrderStepName): OrderStep {
  return o.steps.find((s) => s.name === name) as OrderStep;
}
const out = (o: Order, name: OrderStepName) => step(o, name).output;

export function newOrder(instruction: string, opts: { parent?: Order; feedback?: string; continueFrom?: Order } = {}): Order {
  const now = new Date().toISOString();
  const base = opts.parent ?? null;
  const text = opts.continueFrom
    ? `${instruction}\n\n(앞선 업무 "${opts.continueFrom.title}"에 이어서 진행)`
    : instruction;
  return {
    id: newId("o_"),
    instruction: text.slice(0, 2000),
    title: base?.title ?? instruction.slice(0, 30),
    area: base?.area ?? null,
    revision: base ? base.revision + 1 : 1,
    status: "received",
    steps: STEP_ORDER.map((n) => ({ name: n, status: "pending", by: "", output: "", at: null })),
    feedback: opts.feedback ?? null,
    parentId: base?.id ?? opts.continueFrom?.id ?? null,
    outputFolder: base?.outputFolder ?? null,
    outputFiles: [],
    usedFallback: false,
    createdAt: now,
    updatedAt: now,
    error: null,
  };
}

interface StepRun {
  output: string;
  fallback: boolean;
  patch?: Partial<Order>;
}

/** 한 단계 실행 — AI 키가 없으면 문장 틀로 채워 흐름은 끝까지 갑니다. */
async function runStep(o: Order, name: OrderStepName, parentReport: string | null): Promise<StepRun> {
  const who = assignee(name, o.area);
  const call = async (prompt: string, tier: Tier, vars: Record<string, string>, max: number, fallback: () => string) => {
    const r = await callLLM({
      purpose: `team-${name}`,
      tier,
      prompt: `team/${prompt}`,
      vars: { ...persona(who), ...vars },
      maxOutputTokens: max,
      fallback,
    });
    return { output: r.text.trim(), fallback: r.usedFallback };
  };
  const NOKEY = "(AI 키가 없어 문장 틀로 채웠습니다. 키를 넣으면 실제 내용으로 바뀝니다.)";

  switch (name) {
    case "intake": {
      const instruction = o.feedback
        ? `${o.instruction}\n\n[수정 요청 — ${o.revision}판]\n${o.feedback}\n\n[앞 판 보고]\n${parentReport ?? ""}`
        : o.instruction;
      const AREA_CODES = (await getAreas()).map((a) => a.code);
      const ruleArea = classifyByRules({ subject: o.instruction })?.area ?? RULES.default;
      const r = await call("intake", "FAST", { instruction, areaCodes: AREA_CODES.join(", ") }, 600, () =>
        [ruleArea, o.title, `- 목적: ${o.instruction}`, "- 결과물 형태: 워드 문서", "- 분량: A4 1~2쪽", `- 주의: [확인 필요] 표시 유지`, NOKEY].join("\n"),
      );
      const lines = r.output.split("\n");
      const area = AREA_CODES.includes(lines[0]?.trim().toLowerCase()) ? lines[0].trim().toLowerCase() : o.area ?? ruleArea;
      const title = o.revision > 1 ? o.title : (lines[1]?.trim().replace(/^제목[:：]\s*/, "") || o.title).slice(0, 30);
      return { output: lines.slice(2).join("\n").trim() || r.output, fallback: r.fallback, patch: { area, title } };
    }
    case "meeting":
      return call("meeting", "FAST", { brief: out(o, "intake") }, 700, () =>
        `① 분담: ${assignee("work", o.area).name} 작성, ${who.name} 검토\n② 점검 항목\n- 지시 목적에 맞는가\n- [확인 필요] 표시가 빠지지 않았는가\n- 개인정보를 지어내지 않았는가\n③ 찾아볼 주제\n- ${o.title}\n${NOKEY}`,
      );
    case "research":
      return call("research", "MAIN", { brief: out(o, "intake"), meeting: out(o, "meeting") }, 1200, () =>
        `# 참고 자료\n- ${o.title} 관련 기존 자료·규정 [확인 필요]\n- 학교 내부 양식 확인 [확인 필요]\n${NOKEY}`,
      );
    case "work":
      return call(
        "work",
        "MAIN",
        { brief: out(o, "intake"), meeting: out(o, "meeting"), research: out(o, "research"), previous: o.feedback ? `수정 요청: ${o.feedback}` : "(없음)" },
        3000,
        () => `# ${o.title}\n\n## 목적\n- ${o.instruction}\n\n## 내용\n- [확인 필요] 본문을 채워 주세요.\n\n## 일정·준비물\n- [확인 필요]\n\n${NOKEY}`,
      );
    case "review":
      return call("review", "MAIN", { meeting: out(o, "meeting"), draft: out(o, "work") }, 600, () => `통과\n없음\n${NOKEY}`);
    case "integrate": {
      const review = out(o, "review");
      const needsFix = /^\s*보완/.test(review) && teamConfig.limits.maxReviewRounds > 0;
      if (!needsFix) return { output: out(o, "work"), fallback: false };
      return call(
        "work",
        "MAIN",
        { brief: out(o, "intake"), meeting: out(o, "meeting"), research: out(o, "research"), previous: `앞 결과:\n${out(o, "work")}\n\n검토 의견(반영할 것):\n${review}` },
        3000,
        () => out(o, "work"),
      );
    }
    case "final":
      return call("review", "MAIN", { meeting: "공통 규칙 준수 여부, 지시 목적 충족 여부", draft: out(o, "integrate") }, 500, () => `통과\n없음\n${NOKEY}`);
    case "report":
      return call(
        "report",
        "FAST",
        { instruction: o.instruction, final: out(o, "integrate"), review: `${out(o, "review")}\n${out(o, "final")}` },
        900,
        () => `## 요약\n- "${o.title}" ${o.revision}판 초안을 만들었습니다.\n## 결정 필요\n- 없음\n## 확인 필요\n- 본문의 [확인 필요] 항목\n## 다음 할 일\n- 결과물을 열어 검토한 뒤 마무리·수정을 고르세요.\n${NOKEY}`,
      );
  }
}

const runningOrders = new Set<string>();

/** 지시 하나를 끝까지(또는 오류까지) 진행 */
export async function runOrder(id: string): Promise<Order | null> {
  if (runningOrders.has(id)) return null;
  runningOrders.add(id);
  const store = getStore();
  try {
    let o = await store.get("orders", id);
    if (!o || o.status === "finalized" || o.status === "reported") return o;
    o = (await store.update("orders", id, { status: "running", updatedAt: new Date().toISOString() })) as Order;
    const parentReport = o.parentId ? (await store.get("orders", o.parentId))?.steps.find((s) => s.name === "report")?.output ?? null : null;

    for (const name of STEP_ORDER) {
      if (step(o, name).status === "done") continue;
      const who = assignee(name, o.area);
      o.steps = o.steps.map((s) => (s.name === name ? { ...s, status: "running", by: who.name } : s));
      o = (await store.update("orders", id, { steps: o.steps })) as Order;
      try {
        const r = await runStep(o, name, parentReport);
        o.steps = o.steps.map((s) => (s.name === name ? { ...s, status: "done", output: r.output, at: new Date().toISOString() } : s));
        o = (await store.update("orders", id, {
          ...r.patch,
          steps: o.steps,
          usedFallback: o.usedFallback || r.fallback,
          updatedAt: new Date().toISOString(),
        })) as Order;
      } catch (e) {
        const msg = e instanceof Error ? e.message : "오류";
        o.steps = o.steps.map((s) => (s.name === name ? { ...s, status: "error", output: msg } : s));
        await store.update("orders", id, { steps: o.steps, status: "error", error: `${STEP_LABEL[name]} 단계 오류: ${msg}` });
        await audit("AI", "업무 지시 오류", o.title, msg);
        return await store.get("orders", id);
      }
    }

    // 결과물 저장(PC에서만)
    const saved = await saveOrderOutputs({
      title: o.title,
      revision: o.revision,
      folder: o.outputFolder,
      main: out(o, "integrate"),
      report: out(o, "report"),
      research: out(o, "research"),
    }).catch((e: unknown) => {
      throw new Error(`[결과물] 저장 실패: ${e instanceof Error ? e.message : ""}`);
    });
    o = (await store.update("orders", id, {
      status: "reported",
      outputFolder: saved?.folder ?? o.outputFolder,
      outputFiles: saved?.files ?? [],
      updatedAt: new Date().toISOString(),
    })) as Order;
    await audit("AI", "업무 보고 도착", o.title, saved ? `${saved.files.length}개 파일 저장` : "화면으로만(클라우드)");
    return o;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "오류";
    await store.update("orders", id, { status: "error", error: msg });
    return await store.get("orders", id);
  } finally {
    runningOrders.delete(id);
  }
}

/** 서버 재시작 등으로 멈춘 지시를 이어받습니다(예약 작업 resume-orders). */
export async function resumeOrders(): Promise<number> {
  const store = getStore();
  const pending = (await store.list("orders")).filter((o) => (o.status === "received" || o.status === "running") && !runningOrders.has(o.id));
  for (const o of pending) {
    // 진행 중 표시로 멈춘 단계는 처음부터 다시
    const steps = o.steps.map((s) => (s.status === "running" ? { ...s, status: "pending" as const } : s));
    await store.update("orders", o.id, { steps });
    await runOrder(o.id);
  }
  return pending.length;
}

/** 접수: 바로 "접수됨"으로 저장하고, 처리는 서버에서 이어갑니다. 클라우드에서는 접수만(PC가 1분 안에 이어받음). */
export async function submitOrder(o: Order): Promise<Order> {
  await getStore().insert("orders", o);
  await audit("사람", "업무 지시", o.title, o.revision > 1 ? `${o.revision}판 수정 요청` : "접수됨");
  if (!process.env.VERCEL) void runOrder(o.id);
  return o;
}
