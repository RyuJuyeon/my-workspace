import { body, fail, handle, ok } from "@/lib/http";
import { callLLM } from "@/lib/llm";

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ text?: string }>(req);
    const text = (b.text ?? "").trim();
    if (!text) return fail("요약할 글을 넣으세요.");
    const r = await callLLM({
      purpose: "summarize",
      tier: "FAST",
      prompt: "summarize",
      vars: { text: text.slice(0, 8000) },
      maxOutputTokens: 400,
      fallback: () => {
        // 문장 틀: 문장 앞부분 3개를 뽑아 줄로 만듭니다(AI 없이).
        const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?。]|다\.)\s+/).filter(Boolean);
        return sentences.slice(0, 3).map((s) => `- ${s.slice(0, 80)}`).join("\n") + "\n(문장 틀 요약 — AI 키를 넣으면 실제 요약으로 바뀝니다)";
      },
    });
    return ok(r);
  });
}
