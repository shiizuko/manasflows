import { SendTaskSuccessCommand, SFNClient } from "@aws-sdk/client-sfn";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { z } from "zod";
import { verifyTs } from "../lib/ids.js";
import { secret } from "../lib/secrets.js";
import { getCase, patchCase } from "../lib/store.js";

const sfn = new SFNClient({});
const Payload = z.object({
  caseId: z.string().min(1),
  prUrl: z.string().url().optional(),
  checksPassed: z.boolean(),
  reproduced: z.boolean(),
  reproduction: z.string().optional(),
  summary: z.string(),
});

/** Called by the fix workflow when it finishes. Only a PR that reproduced the defect and passed the checks counts as "resolvido". */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const body = event.body ?? "";
  if (!verifyTs(await secret("fix-callback-secret"), event.headers["x-workflow-timestamp"], event.headers["x-workflow-signature"], body)) return { statusCode: 401, body: "invalid signature" };
  const parsed = Payload.safeParse(JSON.parse(body));
  if (!parsed.success) return { statusCode: 400, body: parsed.error.message };
  const p = parsed.data;

  const c = await getCase(p.caseId);
  if (!c?.taskToken) return { statusCode: 409, body: "case is not waiting for a fix" };
  const ok = p.reproduced && p.checksPassed && Boolean(p.prUrl);
  await patchCase(c.id, {
    taskToken: "",
    verdict: ok ? "resolvido" : "duvida",
    prUrl: p.prUrl,
    deploy: ok ? "staging" : undefined,
    gates: { isBug: true, fixEnabled: true, reproduced: p.reproduced, checksPassed: p.checksPassed },
    reproduction: p.reproduction,
    reason: ok ? p.summary : `A correção automática não passou (${p.reproduced ? "checagens vermelhas" : "defeito não reproduzido"}): ${p.summary}`,
  });
  await sfn.send(new SendTaskSuccessCommand({ taskToken: c.taskToken, output: JSON.stringify({ caseId: c.id }) }));
  return { statusCode: 200, body: "ok" };
}
