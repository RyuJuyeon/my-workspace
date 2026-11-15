import { audit, getStore } from "@/lib/data";
import { body, fail, handle, ok } from "@/lib/http";
import { exportNotes, initVault, vaultDir, writeDailyLog } from "@/lib/vault";
import { getAreas } from "@/lib/settings";
import { kstDate } from "@/lib/time";

export async function GET() {
  return handle(async () => ok({ dir: vaultDir(), cloud: Boolean(process.env.VERCEL) }));
}

export async function POST(req: Request) {
  return handle(async () => {
    if (process.env.VERCEL) return fail("두뇌 볼트는 PC 서버에서만 씁니다.", 409);
    const b = await body<{ action?: "init" | "export" | "daily" }>(req);
    if (b.action === "init") {
      const r = initVault(undefined, await getAreas());
      await audit("사람", "두뇌 볼트 초기화", "두뇌 볼트", `새로 만든 파일 ${r.created.length}개`);
      return ok(r);
    }
    if (b.action === "export") {
      const r = exportNotes(await getStore().list("notes"), undefined, await getAreas());
      await audit("사람", "지식 노트 내보내기", "두뇌 볼트", `${r.written}개`);
      return ok({ ...r, dir: vaultDir() });
    }
    if (b.action === "daily") return ok(await writeDailyLog(kstDate()));
    return fail("동작이 올바르지 않습니다.");
  });
}
