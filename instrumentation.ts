// 서버가 뜰 때 한 번 실행 — PC 상시 서버에서 1분마다 예약 작업 목록을 한국 시각으로 대조해 실행합니다(10-A).
// 클라우드(Vercel)에서는 켜지 않습니다. 개발 서버에서는 SCHEDULER=on 일 때만.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.VERCEL) return;
  const on = process.env.SCHEDULER === "on" || (process.env.NODE_ENV === "production" && process.env.SCHEDULER !== "off");
  if (!on) return;

  const g = globalThis as unknown as { __scheduler?: NodeJS.Timeout };
  if (g.__scheduler) return;
  const { tick } = await import("./lib/jobs");
  const loop = () => {
    tick(new Date()).catch((e: unknown) => console.error("[스케줄러]", e instanceof Error ? e.name : "error"));
  };
  // 다음 분 정각에 맞춰 시작한 뒤 1분마다
  const delay = 60_000 - (Date.now() % 60_000) + 500;
  setTimeout(() => {
    loop();
    g.__scheduler = setInterval(loop, 60_000);
  }, delay);
  console.log("[스케줄러] 켜짐 — 1분마다 예약 작업을 확인합니다.");
}
