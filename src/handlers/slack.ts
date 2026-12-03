import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { clientFromSlackChannel, companyIdOf } from "../lib/context.js";
import { openOrResume } from "../lib/flow.js";
import { caseId, hmacHex, safeEqual } from "../lib/ids.js";
import { secret } from "../lib/secrets.js";
import { getCase } from "../lib/store.js";

interface SlackEvent {
  type: string;
  text?: string;
  user?: string;
  channel?: string;
  ts?: string;
  thread_ts?: string;
  bot_id?: string;
  subtype?: string;
}

/** Slack signs every request; anything unsigned or older than 5 minutes is dropped. */
async function validSignature(event: APIGatewayProxyEventV2, body: string): Promise<boolean> {
  const ts = event.headers["x-slack-request-timestamp"];
  const sig = event.headers["x-slack-signature"];
  if (!ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const matches = (key: string | undefined) => Boolean(key) && safeEqual(`v0=${hmacHex(key as string, `v0:${ts}:${body}`)}`, sig);
  if (matches(await secret("slack-signing-secret"))) return true;
  // The secret may have just been changed: read it again before refusing.
  return matches(await secret("slack-signing-secret", { fresh: true }));
}

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const body = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : (event.body ?? "");
  if (!(await validSignature(event, body))) return { statusCode: 401, body: "invalid signature" };

  const payload = JSON.parse(body) as { type: string; challenge?: string; event?: SlackEvent };
  if (payload.type === "url_verification") return { statusCode: 200, body: payload.challenge ?? "" };

  const e = payload.event;
  if (!e || e.bot_id || e.subtype || !e.text || !e.channel || !e.ts) return { statusCode: 200, body: "ignored" };
  // A mention opens a case; a plain thread reply only matters to a case that is waiting for it.
  const opens = e.type === "app_mention";
  const follows = e.type === "message" && Boolean(e.thread_ts);
  if (!opens && !follows) return { statusCode: 200, body: "ignored" };
  if (follows && !opens) {
    const known = await getCase(caseId("slack", `${e.channel}:${e.thread_ts}`));
    if (!known) return { statusCode: 200, body: "ignored" };
  }

  const result = await openOrResume({
    source: "slack",
    originRef: `${e.channel}:${e.thread_ts ?? e.ts}`,
    client: clientFromSlackChannel(e.channel),
    companyId: companyIdOf(clientFromSlackChannel(e.channel)),
    requester: e.user ?? "desconhecido",
    message: e.text,
  });
  return { statusCode: 200, body: result };
}
