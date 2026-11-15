import { NextResponse } from "next/server";
import { ApprovalError } from "@/lib/approval";

export function ok(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

/** 오류를 사람이 읽을 문장으로. 내부 오류 문구(비밀값이 섞일 수 있음)는 그대로 내보내지 않습니다. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApprovalError) return fail(e.message, 409);
    if (e instanceof Error && e.message.startsWith("[")) return fail(e.message, 500);
    console.error("[api]", e instanceof Error ? e.name : "error");
    return fail("처리 중 오류가 났습니다.", 500);
  }
}
