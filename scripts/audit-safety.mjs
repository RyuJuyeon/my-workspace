#!/usr/bin/env node
// 안전 점검(가이드 5-C, 부록 A-6) — 전체 코드를 검색해 결과를 표로 보여 줍니다.
// 사용: npm run audit:safety   → 모든 항목 0건이어야 합니다(0건이 아니면 종료 코드 1).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_DIRS = ["app", "lib"];
const ROOT_FILES = ["proxy.ts", "instrumentation.ts"];
const EXT = /\.(ts|tsx|js|mjs)$/;

function walk(dir) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return walk(rel);
    return EXT.test(e.name) ? [rel.split(path.sep).join("/")] : [];
  });
}

const files = [...SCAN_DIRS.flatMap(walk), ...ROOT_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)))];
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

/** 각 점검: 이름, 찾을 패턴, 허용 파일(이 파일 안에서는 정상) */
const CHECKS = [
  {
    name: "① 승인 없이 실행: 실행기(actions) 직접 import",
    re: /from\s+["'][^"']*approval\/actions["']|from\s+["']\.\/actions["']/,
    allow: ["lib/approval/execute.ts"],
  },
  {
    name: "① 승인 없이 실행: executeApproval 직접 호출",
    re: /\bexecuteApproval\s*\(/,
    allow: ["lib/approval/execute.ts", "lib/approval/index.ts"],
  },
  {
    name: "① 승인 없이 실행: Google 발송·일정 쓰기 함수 호출",
    re: /\b(sendGmail|createGmailDraft|insertCalendarEvent)\s*\(/,
    allow: ["lib/approval/actions.ts", "lib/integrations/google.ts"],
  },
  {
    name: "① 승인 없이 실행: 메일 발송 라이브러리 사용",
    re: /from\s+["'](nodemailer|@sendgrid\/mail|resend)["']|gmail\.users\.messages\.send/,
    allow: ["lib/approval/actions.ts"],
  },
  {
    name: "② 영구 삭제 코드",
    re: /\b(unlinkSync|rmSync|rmdirSync)\b|\bfs\.(unlink|rm|rmdir)\b|\bfsp?\.promises\.(unlink|rm)\b|\)\s*\.delete\s*\(|\bDELETE\s+FROM\b/i,
    allow: [],
  },
  {
    name: "③ AI 관문 우회: AI SDK 직접 import",
    re: /from\s+["']@anthropic-ai\/sdk["']|require\(["']@anthropic-ai\/sdk["']\)/,
    allow: ["lib/llm/index.ts"],
  },
  {
    name: "⑤ 저장 창구 우회: DB 직접 import",
    re: /from\s+["']@supabase\/supabase-js["']/,
    allow: ["lib/data/supabase.ts"],
  },
  {
    name: "⑤ 저장 창구 우회: 파일 직접 쓰기",
    re: /\b(writeFileSync|writeFile|renameSync|appendFileSync)\s*\(/,
    allow: ["lib/data/local.ts", "lib/team/output.ts", "lib/vault/index.ts"],
  },
  {
    name: "⑤ 저장 창구 우회: 파일 복사",
    re: /\bcopyFileSync\s*\(/,
    allow: ["lib/data/backup.ts"],
  },
  {
    name: "⑧ 예약 작업 문: CRON_SECRET 검사 없는 cron 라우트",
    re: /__CRON_ROUTE_CHECK__/,
    allow: [],
  },
  {
    name: "④ 비밀값이 로그에 찍힐 수 있는 곳",
    re: /console\.\w+\([^)]*process\.env/,
    allow: [],
  },
];

const rows = [];
let total = 0;
for (const c of CHECKS) {
  const hits = [];
  for (const f of files) {
    if (c.allow.includes(f)) continue;
    read(f)
      .split(/\r?\n/)
      .forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return; // 주석 줄은 제외
        if (c.re.test(line)) hits.push(`${f}:${i + 1}`);
      });
  }
  total += hits.length;
  rows.push({ 점검: c.name, 건수: hits.length, 위치: hits.slice(0, 5).join(", ") || "-" });
}

// ⑧ cron 라우트는 반드시 CRON_SECRET 을 검사해야 함
const cronFiles = files.filter((f) => f.startsWith("app/api/cron/"));
const cronMissing = cronFiles.filter((f) => !/process\.env\.CRON_SECRET/.test(read(f)) || !/timingSafeEqual/.test(read(f)));
const cronRow = rows.find((r) => r.점검.startsWith("⑧"));
cronRow.건수 = cronMissing.length;
cronRow.위치 = cronMissing.join(", ") || "-";
total += cronMissing.length;

// ⑥ 저장 창구에 삭제 함수가 없는지(인터페이스 검사)
const storeSrc = read("lib/data/store.ts");
const deleteMethod = /^\s*(delete|remove|destroy|purge)\w*\s*[<(]/m.test(storeSrc) ? 1 : 0;
total += deleteMethod;
rows.push({ 점검: "② Store 인터페이스에 삭제 함수", 건수: deleteMethod, 위치: deleteMethod ? "lib/data/store.ts" : "-" });

console.log(`\n안전 점검 — 검색한 파일 ${files.length}개\n`);
console.table(rows);
console.log(total === 0 ? "\n✅ 모든 항목 0건입니다.\n" : `\n❌ ${total}건 발견 — 고친 뒤 다시 실행하세요.\n`);

if (process.argv.includes("--json")) {
  process.stdout.write(JSON.stringify({ total, rows }));
}
process.exitCode = total === 0 ? 0 : 1;
