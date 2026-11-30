import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Source } from "./types.js";

/** Same origin thread -> same case id, so retries and follow-ups never open a second case. */
export function caseId(source: Source, originRef: string): string {
  return createHash("sha256").update(`${source}:${originRef}`).digest("hex").slice(0, 12);
}

export function hmacHex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

/** Signature over `<timestamp>.<body>`, so a captured request cannot be replayed after 5 minutes. */
export function signTs(secret: string, timestamp: string, body: string): string {
  return hmacHex(secret, `${timestamp}.${body}`);
}

export function verifyTs(secret: string | undefined, timestamp: string | undefined, signature: string | undefined, body: string): boolean {
  if (!secret || !timestamp || !signature) return false;
  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > 300) return false;
  return safeEqual(signTs(secret, timestamp, body), signature);
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
