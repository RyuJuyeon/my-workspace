// 결과물 저장(PROMPT 7-C) — 결과물/날짜/시각_제목/날짜6자리_판번호_제목.docx
// 같은 이름이 있으면 덮어쓰지 않고 번호를 붙입니다. 파일 저장은 PC 서버에서만(클라우드는 화면으로만).
import fs from "node:fs";
import path from "node:path";
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { kstDate, kstTime } from "@/lib/time";

export function outputRoot(): string {
  return process.env.OUTPUT_DIR
    ? path.resolve(/*turbopackIgnore: true*/ process.env.OUTPUT_DIR)
    : path.join(/*turbopackIgnore: true*/ process.cwd(), "결과물");
}

/** Windows 파일 이름에 못 쓰는 글자를 빼고 40자로 */
export function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "결과물";
}

/** 같은 이름이 있으면 "이름 (2).docx" */
export function uniquePath(file: string): string {
  if (!fs.existsSync(file)) return file;
  const ext = path.extname(file);
  const base = file.slice(0, -ext.length);
  for (let i = 2; i < 1000; i++) {
    const p = `${base} (${i})${ext}`;
    if (!fs.existsSync(p)) return p;
  }
  throw new Error("[결과물] 같은 이름의 파일이 너무 많습니다.");
}

/** 아주 간단한 마크다운 → 워드: #, ##, ###, -, 1., **굵게** */
export function markdownToParagraphs(md: string): Paragraph[] {
  const out: Paragraph[] = [];
  const runs = (text: string) =>
    text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((t) =>
      t.startsWith("**") && t.endsWith("**") ? new TextRun({ text: t.slice(2, -2), bold: true }) : new TextRun(t),
    );
  for (const raw of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      out.push(new Paragraph(""));
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      const level = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][h[1].length - 1];
      out.push(new Paragraph({ heading: level, children: runs(h[2]) }));
      continue;
    }
    const b = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (b) {
      out.push(new Paragraph({ bullet: { level: /^\s{2,}/.test(line) ? 1 : 0 }, children: runs(b[1]) }));
      continue;
    }
    out.push(new Paragraph({ children: runs(line) }));
  }
  return out;
}

export async function markdownToDocx(md: string, title: string): Promise<Buffer> {
  const doc = new Document({
    creator: "나의 AI 워크스페이스",
    title,
    styles: { default: { document: { run: { font: "맑은 고딕", size: 22 } } } },
    sections: [
      {
        children: [
          new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${kstDate()} 작성 · AI 초안 — 사람 검토 필요`, size: 18, color: "777777" })] }),
          ...markdownToParagraphs(md),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export interface SaveInput {
  title: string;
  revision: number;
  folder: string | null; // 수정판이면 앞 판과 같은 폴더
  main: string;
  report: string;
  research: string;
  now?: Date;
}

export async function saveOrderOutputs(input: SaveInput): Promise<{ folder: string; files: string[] } | null> {
  if (process.env.VERCEL) return null; // 클라우드: 화면으로만
  const now = input.now ?? new Date();
  const date = kstDate(now);
  const title = safeName(input.title);
  const folder =
    input.folder && fs.existsSync(input.folder)
      ? input.folder
      : uniquePath(path.join(outputRoot(), date, `${kstTime(now).replace(":", "")}_${title}`));
  fs.mkdirSync(path.join(folder, "md"), { recursive: true });

  const prefix = `${date.slice(2).replace(/-/g, "")}_${String(input.revision).padStart(2, "0")}`;
  const files: string[] = [];
  const write = async (name: string, md: string, docTitle: string) => {
    const docx = uniquePath(path.join(folder, `${prefix}_${name}.docx`));
    fs.writeFileSync(docx, await markdownToDocx(md, docTitle));
    files.push(docx);
    const mdFile = uniquePath(path.join(folder, "md", `${prefix}_${name}.md`));
    fs.writeFileSync(mdFile, md, "utf8");
  };
  await write(title, input.main, input.title);
  await write("업무보고", input.report, `${input.title} — 업무 보고`);
  await write("참고자료", input.research, `${input.title} — 참고 자료`);
  return { folder, files };
}
