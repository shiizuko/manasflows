import { SendTaskSuccessCommand, SFNClient } from "@aws-sdk/client-sfn";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { getCase, patchCase } from "../lib/store.js";
import type { Decision } from "../lib/types.js";

const sfn = new SFNClient({});
const ACTIONS: Decision["action"][] = ["devolver", "perguntar", "assumir", "enviar", "encerrar", "autorizar_deploy", "avisar", "reabrir"];

/** Called by the painel resolutivo. Records who decided what, then resumes the paused execution. */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const id = event.pathParameters?.id;
  const body = JSON.parse(event.body ?? "{}") as { action?: Decision["action"]; by?: string; note?: string };
  if (!id || !body.action || !ACTIONS.includes(body.action) || !body.by) return { statusCode: 400, body: "id, action and by are required" };

  const c = await getCase(id);
  if (!c) return { statusCode: 404, body: "case not found" };
  if (!c.taskToken) return { statusCode: 409, body: "case is not waiting for a decision" };

  const decision: Decision = { at: new Date().toISOString(), by: body.by, action: body.action, note: body.note };
  await patchCase(id, { taskToken: "" }, decision);
  await sfn.send(new SendTaskSuccessCommand({ taskToken: c.taskToken, output: JSON.stringify({ caseId: id, decision }) }));
  return { statusCode: 200, body: JSON.stringify({ ok: true }) };
}
