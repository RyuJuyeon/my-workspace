import { createApproval } from "@/lib/approval";
import { getStore } from "@/lib/data";
import { fail, handle, ok } from "@/lib/http";
import { callLLM } from "@/lib/llm";
import { invalidateToday } from "@/lib/today";

// 답장 초안 → 승인함(B등급). 여기서는 절대 보내지 않습니다.
export async function POST(_req: Request, ctx: RouteContext<"/api/messages/[id]/draft">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const m = await getStore().get("messages", id);
    if (!m) return fail("메시지를 찾지 못했습니다.", 404);
    if (m.sensitive) return fail("민감 표시된 메시지는 AI 초안을 만들지 않습니다. 직접 작성하세요.");

    const dup = (await getStore().list("approvals")).find(
      (a) => a.status === "pending" && (a.payload as { sourceMessageId?: string }).sourceMessageId === m.id,
    );
    if (dup) return fail("이 메일의 답장 초안이 이미 승인함에 있습니다.", 409);

    const subject = m.subject.replace(/^\[예시\]\s*/, "");
    // AI에게는 보낸 곳 이름·제목·요약만 줍니다. 답장 주소(replyTo)는 넣지 않습니다.
    const r = await callLLM({
      purpose: "reply-draft",
      tier: "MAIN",
      prompt: "reply-draft",
      vars: { fromName: m.fromName, subject, summary: m.summary },
      maxOutputTokens: 600,
      fallback: () =>
        `안녕하세요, ${m.fromName} 담당자님.\n\n보내 주신 "${subject}" 건 잘 받았습니다.\n` +
        `내용 확인 후 [확인 필요: 회신 날짜]까지 회신드리겠습니다.\n\n감사합니다.`,
    });

    const a = await createApproval({
      kind: "send_email",
      title: `답장: ${subject}`,
      reason: `${m.fromName}의 회신 필요 메일. ${r.usedFallback ? "문장 틀로 만든 초안" : `AI(${r.tier}) 초안`}입니다. 보내기 전에 고치세요.`,
      payload: { to: m.replyTo ?? "", subject: `Re: ${subject}`, body: r.text, sourceMessageId: m.id },
    });
    invalidateToday();
    return ok({ approval: a, usedFallback: r.usedFallback, note: r.note }, { status: 201 });
  });
}
