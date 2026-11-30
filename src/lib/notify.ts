import { signTs } from "./ids.js";
import { secret } from "./secrets.js";
import type { RequestCase } from "./types.js";

/**
 * Posts in the origin thread, so the answer stays anchored to the request. For the Concierge the
 * product stores it as an internal note: in this phase nothing reaches the customer from here.
 */
export async function reply(c: RequestCase, text: string): Promise<void> {
  if (c.source === "slack") {
    const token = await secret("slack-bot-token");
    if (!token) throw new Error("slack-bot-token is not set");
    const [channel, thread_ts] = c.originRef.split(":");
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel, thread_ts, text }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await res.json()) as { ok: boolean; error?: string };
    if (!body.ok) throw new Error(`Slack refused the message: ${body.error}`);
    return;
  }
  const url = process.env.CONCIERGE_REPLY_URL;
  const key = await secret("concierge-secret");
  if (!url || !key) throw new Error("Concierge reply route is not configured");
  const payload = JSON.stringify({ conversationId: c.originRef, text });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-workflow-timestamp": timestamp, "x-workflow-signature": signTs(key, timestamp, payload) },
    body: payload,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Concierge refused the message: ${res.status}`);
}
