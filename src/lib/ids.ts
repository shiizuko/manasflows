import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Source } from "./types.js";

/** Same origin thread -> same case id, so retries and follow-ups never open a second case. */
export function caseId(source: Source, originRef: string): string {
  return createHash("sha256").update(`${source}:${originRef}`).digest("hex").slice(0, 12);
}

export function hmacHex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
