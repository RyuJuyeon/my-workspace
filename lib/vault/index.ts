// 두뇌 볼트(PROMPT 8-B) — AI가 먼저 읽는 마크다운 폴더.
// 초기화는 여러 번 실행해도 안전(있는 파일은 그대로). 삭제 함수는 만들지 않습니다.
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_AREAS } from "@/lib/settings";
import { getStore } from "@/lib/data";
import { kstDate, kstTime } from "@/lib/time";
import type { Area, Note } from "@/lib/types";

export function vaultDir(): string {
  return process.env.VAULT_DIR
    ? path.resolve(/*turbopackIgnore: true*/ process.env.VAULT_DIR)
    : path.join(/*turbopackIgnore: true*/ process.cwd(), "두뇌볼트");
}

function writeIfAbsent(root: string, file: string, content: string, created: string[]): void {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
  created.push(path.relative(root, file).split(path.sep).join("/"));
}

function frontmatter(f: Record<string, string | string[]>): string {
  const lines = Object.entries(f).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(", ")}]` : v}`);
  return `---\n${lines.join("\n")}\n---\n`;
}

export function initVault(dir: string = vaultDir(), areas: Area[] = DEFAULT_AREAS): { dir: string; created: string[] } {
  if (process.env.VERCEL) return { dir, created: [] };
  const created: string[] = [];
  const today = kstDate();
  fs.mkdirSync(dir, { recursive: true });
  writeIfAbsent(
    dir,
    path.join(dir, "00_색인.md"),
    `${frontmatter({ 종류: "색인", 영역: "전체", 상태: "유지", 태그: ["지도"], 출처: "워크스페이스", 수정일: today })}
# 두뇌 볼트 색인 — AI가 가장 먼저 읽는 지도

- [[00_AI_규칙]] — AI가 이 폴더를 읽고 쓸 때 지킬 규칙
- [[전체목록]] — 모든 노트 목록
- 영역 폴더: ${areas.map((a) => a.name).join(" · ")}
- 지식/ — 지식 노트(워크스페이스에서 내보낸 것)
- 하루기록/ — 날짜별 하루 기록
- 템플릿/ — 새 노트 틀
`,
    created,
  );
  writeIfAbsent(
    dir,
    path.join(dir, "00_AI_규칙.md"),
    `${frontmatter({ 종류: "규칙", 영역: "전체", 상태: "유지", 태그: ["규칙"], 출처: "워크스페이스", 수정일: today })}
# AI 읽기·쓰기 규칙

1. 먼저 [[00_색인]]을 읽고, 필요한 노트만 엽니다.
2. 노트를 지우지 않습니다. 고칠 때는 머리말의 수정일을 바꿉니다.
3. 학생·학부모 실명과 연락처를 쓰지 않습니다.
4. 확인하지 못한 내용은 [확인 필요]로 표시합니다.
5. 머리말(종류·영역·상태·태그·출처·수정일)은 지우거나 바꾸지 않습니다 — 사람이 정합니다.
`,
    created,
  );
  for (const a of areas) {
    writeIfAbsent(dir, path.join(dir, a.name, "README.md"), `# ${a.name}\n\n${a.description}\n`, created);
  }
  writeIfAbsent(
    dir,
    path.join(dir, "템플릿", "노트템플릿.md"),
    `${frontmatter({ 종류: "노트", 영역: "", 상태: "초안", 태그: [], 출처: "", 수정일: "" })}
# 제목

## 핵심

## 근거·출처

## 연결
- [[]]
`,
    created,
  );
  fs.mkdirSync(path.join(dir, "지식"), { recursive: true });
  fs.mkdirSync(path.join(dir, "하루기록"), { recursive: true });
  writeIfAbsent(dir, path.join(dir, "전체목록.md"), "# 전체 목록\n\n(지식 노트를 내보내면 채워집니다)\n", created);
  return { dir, created };
}

/** 지식 노트 → 지식/<id>.md (노트마다 자기 파일만 고쳐 씀) + 전체목록.md 다시 만들기 */
export function exportNotes(notes: Note[], dir: string = vaultDir(), areas: Area[] = DEFAULT_AREAS): { written: number } {
  if (process.env.VERCEL) return { written: 0 };
  initVault(dir, areas);
  const areaName = new Map(areas.map((a) => [a.code, a.name]));
  const active = notes.filter((n) => n.status === "active");
  for (const n of active) {
    const md = `${frontmatter({
      종류: n.kind,
      영역: areaName.get(n.area) ?? n.area,
      상태: n.aiLocked ? "잠금" : "활성",
      태그: n.concepts,
      출처: "워크스페이스",
      수정일: kstDate(n.updatedAt),
    })}\n# ${n.title}\n\n${n.body}\n`;
    fs.writeFileSync(path.join(dir, "지식", `${n.id}.md`), md, "utf8");
  }
  const list = active
    .sort((a, b) => a.title.localeCompare(b.title, "ko"))
    .map((n) => `- [[지식/${n.id}|${n.title}]] — ${areaName.get(n.area) ?? n.area} · ${n.kind}`)
    .join("\n");
  fs.writeFileSync(path.join(dir, "전체목록.md"), `# 전체 목록\n\n${list}\n`, "utf8");
  return { written: active.length };
}

/** 하루 기록 — 없을 때만 만듭니다(사람이 고친 기록을 덮어쓰지 않음). 숫자는 코드가 셉니다. */
export async function writeDailyLog(date: string): Promise<{ status: "ok" | "skipped"; message: string }> {
  if (process.env.VERCEL) return { status: "skipped", message: "클라우드에서는 건너뜀" };
  const dir = vaultDir();
  if (!fs.existsSync(path.join(dir, "00_색인.md"))) return { status: "skipped", message: "두뇌 볼트 미초기화 — 건너뜀" };
  const file = path.join(dir, "하루기록", `${date}.md`);
  if (fs.existsSync(file)) return { status: "skipped", message: "오늘 기록 이미 있음" };
  const store = getStore();
  const [tasks, approvals, orders] = await Promise.all([store.list("tasks"), store.list("approvals"), store.list("orders")]);
  const on = (iso: string | null) => Boolean(iso && kstDate(iso) === date);
  const done = tasks.filter((t) => t.status === "done" && on(t.completedAt));
  const decided = approvals.filter((a) => on(a.decidedAt));
  const ordered = orders.filter((o) => on(o.createdAt));
  const md = `${frontmatter({ 종류: "하루기록", 영역: "전체", 상태: "기록", 태그: ["하루"], 출처: "워크스페이스", 수정일: date })}
# ${date} 하루 기록

## 끝낸 일 (${done.length})
${done.map((t) => `- ${t.title} (${kstTime(t.completedAt as string)})`).join("\n") || "- 없음"}

## 승인함 결정 (${decided.length})
${decided.map((a) => `- ${a.title} — ${a.status}`).join("\n") || "- 없음"}

## 업무 지시 (${ordered.length})
${ordered.map((o) => `- ${o.title} — ${o.revision}판`).join("\n") || "- 없음"}

## 메모
-
`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, md, "utf8");
  return { status: "ok", message: `하루기록/${date}.md 만듦` };
}
