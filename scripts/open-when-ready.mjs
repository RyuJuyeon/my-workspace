// 서버가 실제로 응답할 때까지 기다렸다가 브라우저를 엽니다(최대 90초).
import { exec } from "node:child_process";

const url = "http://localhost:3000";
const health = "http://127.0.0.1:3000/api/health";
const deadline = Date.now() + 90_000;

async function ready() {
  try {
    const r = await fetch(health);
    return r.ok;
  } catch {
    return false;
  }
}

while (Date.now() < deadline) {
  if (await ready()) {
    const open = process.platform === "win32" ? `start "" "${url}/today"` : process.platform === "darwin" ? `open ${url}/today` : `xdg-open ${url}/today`;
    exec(open);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
console.log("[!] 90초 안에 서버가 응답하지 않았습니다. 검은 창의 메시지를 확인하세요.");
