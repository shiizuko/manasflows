import { safeEqual } from "../lib/ids.js";
import { secret } from "../lib/secrets.js";

/** POC-level gate for the panel API: one shared token. Replace with real sign-in before wider use. */
export async function handler(event: { headers?: Record<string, string | undefined> }): Promise<{ isAuthorized: boolean }> {
  const expected = await secret("panel-token");
  const got = event.headers?.authorization?.replace(/^Bearer /, "");
  return { isAuthorized: Boolean(expected && got && safeEqual(expected, got)) };
}
