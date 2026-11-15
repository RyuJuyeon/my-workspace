#!/usr/bin/env node
// .env.local 에 ENCRYPTION_KEY 와 CRON_SECRET 이 없으면 무작위 값으로 추가합니다.
// 값은 화면에 출력하지 않습니다. 이미 있으면 아무것도 바꾸지 않습니다.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const file = path.join(process.cwd(), ".env.local");
let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const added = [];
for (const name of ["ENCRYPTION_KEY", "CRON_SECRET"]) {
  if (!new RegExp(`^${name}=.+`, "m").test(text)) {
    if (text && !text.endsWith("\n")) text += "\n";
    text += `${name}=${randomBytes(32).toString("base64url")}\n`;
    added.push(name);
  }
}
if (added.length) {
  fs.writeFileSync(file, text, "utf8");
  console.log(`.env.local: ${added.join(", ")} 를 새로 만들었습니다(값은 표시하지 않음).`);
}
