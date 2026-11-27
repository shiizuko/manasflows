import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { putCase } from "../lib/store.js";
import type { RequestCase } from "../lib/types.js";

const sfn = new SFNClient({});

/** Slack signs every request; anything unsigned or older than 5 minutes is dropped. */
function validSlackSignature(event: APIGatewayProxyEventV2, body: string): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET;
  const ts = event.headers["x-slack-request-timestamp"];
  const sig = event.headers["x-slack-signature"];
  if (!secret || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = `v0=${createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const body = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : (event.body ?? "");
  if (!validSlackSignature(event, body)) return { statusCode: 401, body: "invalid signature" };

  const payload = JSON.parse(body) as {
    type: string;
    challenge?: string;
    event?: { type: string; text?: string; user?: string; channel?: string; ts?: string; thread_ts?: string; bot_id?: string };
  };
  if (payload.type === "url_verification") return { statusCode: 200, body: payload.challenge ?? "" };

  const e = payload.event;
  if (!e || e.type !== "app_mention" || e.bot_id || !e.text || !e.channel || !e.ts) return { statusCode: 200, body: "ignored" };

  const originRef = `${e.channel}:${e.thread_ts ?? e.ts}`;
  // Same thread -> same case id, so Slack retries do not open a second case.
  const id = createHash("sha256").update(`slack:${originRef}`).digest("hex").slice(0, 12);
  const item: RequestCase = {
    pk: `CASE#${id}`,
    id,
    source: "slack",
    originRef,
    client: "desconhecido",
    requester: e.user ?? "desconhecido",
    message: e.text,
    receivedAt: new Date().toISOString(),
    decisions: [],
  };
  try {
    await putCase(item);
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") return { statusCode: 200, body: "duplicate" };
    throw err;
  }
  await sfn.send(new StartExecutionCommand({ stateMachineArn: process.env.STATE_MACHINE_ARN, name: id, input: JSON.stringify({ caseId: id }) }));
  return { statusCode: 200, body: "ok" };
}
