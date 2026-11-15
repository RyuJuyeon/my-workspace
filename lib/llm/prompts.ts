// 지시문은 코드에 쓰지 않고 prompts/*.md 에 둡니다. 파일마다 "## system"과 "## user" 절이 반드시 있어야 합니다.
import fs from "node:fs";
import path from "node:path";

export interface PromptParts {
  system: string;
  user: string;
}

export class PromptFormatError extends Error {}

/** 마크다운 문자열에서 ## system / ## user 절을 뽑습니다. 빠지면 오류. */
export function parsePrompt(markdown: string, name = "(지시문)"): PromptParts {
  const sections = new Map<string, string>();
  let current: string | null = null;
  let buf: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const m = /^##\s+(\w+)\s*$/.exec(line);
    if (m) {
      if (current) sections.set(current, buf.join("\n").trim());
      current = m[1].toLowerCase();
      buf = [];
    } else if (current) {
      buf.push(line);
    }
  }
  if (current) sections.set(current, buf.join("\n").trim());

  const missing = ["system", "user"].filter((k) => !sections.get(k));
  if (missing.length) {
    throw new PromptFormatError(`지시문 ${name}에 '## ${missing.join("', '## ")}' 절이 없습니다.`);
  }
  return { system: sections.get("system") as string, user: sections.get("user") as string };
}

/** {{이름}} 자리에 값을 끼워 넣습니다. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) =>
    vars[k] === undefined ? `[확인 필요: ${k}]` : String(vars[k]),
  );
}

export function loadPrompt(name: string, vars: Record<string, string | number> = {}): PromptParts {
  const file = path.join(process.cwd(), "prompts", `${name}.md`);
  const parts = parsePrompt(fs.readFileSync(file, "utf8"), `${name}.md`);
  return { system: fill(parts.system, vars), user: fill(parts.user, vars) };
}
