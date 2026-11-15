// 암호화·서명 — 토큰 저장(AES-256-GCM)과 로그인 세션(HMAC). 키는 ENCRYPTION_KEY(.env.local)에서만 읽습니다.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export class MissingKeyError extends Error {
  constructor() {
    super("[보안] ENCRYPTION_KEY 가 없습니다. 실행.bat 을 다시 실행하면 자동으로 만들어집니다.");
  }
}

function key(): Buffer {
  const k = process.env.ENCRYPTION_KEY;
  if (!k || k.length < 16) throw new MissingKeyError();
  return createHash("sha256").update(k).digest();
}

export function hasEncryptionKey(): boolean {
  return Boolean(process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.length >= 16);
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(token: string): string {
  const [v, iv, tag, data] = token.split(".");
  if (v !== "v1") throw new Error("[보안] 알 수 없는 암호문 형식");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

/** 서명된 값: payload.서명 */
export function sign(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", key()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verify<T>(token: string | undefined): T | null {
  if (!token || !hasEncryptionKey()) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expect = createHmac("sha256", key()).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** 계정 가리기: abcdef@gmail.com → ab****@gmail.com */
export function maskAccount(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "***";
  return `${user.slice(0, 2)}${"*".repeat(Math.max(2, user.length - 2))}@${domain}`;
}
