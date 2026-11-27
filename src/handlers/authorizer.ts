import { safeEqual } from "../lib/ids.js";

/** POC-level gate for the panel API: one shared token. Replace with real sign-in before wider use. */
export async function handler(event: { headers?: Record<string, string | undefined> }): Promise<{ isAuthorized: boolean }> {
  const expected = process.env.PANEL_TOKEN;
  const got = event.headers?.authorization?.replace(/^Bearer /, "");
  return { isAuthorized: Boolean(expected && got && safeEqual(expected, got)) };
}
