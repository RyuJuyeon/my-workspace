#!/usr/bin/env node
// 로컬 파일(data/store.json) → Supabase 이관(10-B).
// 1) 먼저 미리 보기:  node --env-file=.env.local scripts/migrate-to-supabase.mjs --dry-run
// 2) 건수를 확인한 뒤: node --env-file=.env.local scripts/migrate-to-supabase.mjs
// 비밀값은 출력하지 않습니다. 같은 id가 있으면 덮어씁니다(upsert). 지우는 동작은 없습니다.
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const TABLE = {
  tasks: "tasks", events: "events", messages: "messages", approvals: "approvals", drafts: "drafts",
  fileRecords: "file_records", audit: "audit_log", llmUsage: "llm_usage", settings: "settings",
  integrations: "integrations", jobs: "jobs", orders: "orders", notes: "notes", clusters: "clusters",
};
const toSnake = (k) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

const dry = process.argv.includes("--dry-run");
const file = path.resolve(process.env.DATA_DIR ?? "data", "store.json");
if (!fs.existsSync(file)) {
  console.error(`자료 파일이 없습니다: ${file}`);
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(file, "utf8"));
const owner = process.env.OWNER_ID;

console.log(`\n이관 ${dry ? "미리 보기" : "실행"} — ${file}\n`);
const rows = Object.entries(TABLE).map(([col, table]) => ({ 표: table, 건수: (data[col] ?? []).length }));
console.table(rows);
if (dry) {
  console.log("미리 보기만 했습니다. 건수가 맞으면 --dry-run 없이 다시 실행하세요.\n");
  process.exit(0);
}
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !owner) {
  console.error("SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY · OWNER_ID 가 .env.local 에 모두 있어야 합니다.");
  process.exit(1);
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
let total = 0;
for (const [col, table] of Object.entries(TABLE)) {
  const items = (data[col] ?? []).map((it) => ({ ...Object.fromEntries(Object.entries(it).map(([k, v]) => [toSnake(k), v])), owner_id: owner }));
  for (let i = 0; i < items.length; i += 200) {
    const { error } = await db.from(table).upsert(items.slice(i, i + 200));
    if (error) {
      console.error(`${table} 실패: ${error.message}`);
      process.exit(1);
    }
  }
  total += items.length;
}
console.log(`\n✅ ${total}건 이관 완료. 서버를 다시 켜면 운영 모드가 됩니다.\n`);
