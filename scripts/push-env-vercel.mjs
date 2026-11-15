#!/usr/bin/env node
// .env.local 의 값을 Vercel 배포 환경변수로 올립니다(10-C 보조). 사람이 직접 실행합니다.
// 값은 화면에 찍지 않고, 값 끝에 줄바꿈이 섞이지 않게 표준 입력으로 넘깁니다.
// 사용: npx vercel login → npx vercel link → node scripts/push-env-vercel.mjs
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const SKIP = new Set(["DEMO_MODE", "DATA_DIR", "OUTPUT_DIR", "VAULT_DIR", "SCHEDULER"]);
const text = fs.readFileSync(".env.local", "utf8");
const pairs = text
  .split(/\r?\n/)
  .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()))
  .filter(Boolean)
  .map((m) => [m[1], m[2].trim().replace(/^"(.*)"$/, "$1")])
  .filter(([k, v]) => v && !SKIP.has(k));

for (const [name, value] of pairs) {
  const r = spawnSync("npx", ["vercel", "env", "add", name, "production", "--force"], {
    input: value, // 줄바꿈 없이
    stdio: ["pipe", "ignore", "pipe"],
    shell: process.platform === "win32",
  });
  console.log(`${r.status === 0 ? "✓" : "✗"} ${name}`);
}
console.log("\n끝. Vercel 화면에서 변수 이름만 확인하세요(값은 출력하지 않았습니다).");
