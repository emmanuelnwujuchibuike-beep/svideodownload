import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * A delivered code at rest (0351 store_order_codes): AES-256-GCM, a fresh 12-byte IV per code, the order id bound in
 * as additional data so a ciphertext copied onto another order fails to open. Format: "v1.<iv>.<tag>.<ciphertext>",
 * each part base64url. The key (STORE_CODE_KEY) never reaches the database or a log.
 */
export interface DeliveredCode {
  code: string;
  pin?: string | null;
  serial?: string | null;
}

const b64 = (b: Buffer) => b.toString("base64url");

export function sealCode(code: DeliveredCode, orderId: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("bad key");
  if (!code.code || typeof code.code !== "string") throw new Error("empty code");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(`store-order:${orderId}`));
  const body = Buffer.concat([c.update(JSON.stringify({ code: code.code, pin: code.pin ?? null, serial: code.serial ?? null }), "utf8"), c.final()]);
  return `v1.${b64(iv)}.${b64(c.getAuthTag())}.${b64(body)}`;
}

export function openCode(sealed: string, orderId: string, key: Buffer): DeliveredCode {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("bad sealed code");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(`store-order:${orderId}`));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  const plain = Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  const j = JSON.parse(plain) as { code?: unknown; pin?: unknown; serial?: unknown };
  if (typeof j.code !== "string" || !j.code) throw new Error("bad sealed code");
  return { code: j.code, pin: typeof j.pin === "string" ? j.pin : null, serial: typeof j.serial === "string" ? j.serial : null };
}
