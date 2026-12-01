import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { z } from "zod";
import { resume } from "../lib/flow.js";
import { getCase, patchCase } from "../lib/store.js";
import type { RequestCase } from "../lib/types.js";

const Body = z.object({
  action: z.enum(["devolver", "perguntar", "assumir", "enviar", "encerrar", "autorizar_deploy", "avisar", "reabrir"]),
  note: z.string().optional(),
  seconds: z.number().nonnegative().optional(),
});
// Authorizing a deploy needs a note too: the person writes what they checked.
const NEEDS_NOTE = new Set(["devolver", "perguntar", "enviar", "avisar", "autorizar_deploy"]);
const SENDS_TEXT = new Set(["perguntar", "enviar", "avisar"]);

/** Called by the painel resolutivo. Records who decided what, then resumes the paused execution. */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const id = event.pathParameters?.id;
  const parsed = Body.safeParse(JSON.parse(event.body ?? "{}"));
  // Who decided comes from the verified sign-in, never from what the page sends.
  const who = (event.requestContext as { authorizer?: { lambda?: { email?: string; name?: string } } }).authorizer?.lambda;
  const by = who?.name || who?.email;
  if (!id || !parsed.success || !by) return { statusCode: 400, body: "action is required" };
  const { action, note, seconds } = parsed.data;
  if (NEEDS_NOTE.has(action) && !note?.trim()) return { statusCode: 400, body: "this action needs a note" };

  const c = await getCase(id);
  if (!c) return { statusCode: 404, body: "case not found" };
  if (!c.taskToken) return { statusCode: 409, body: "case is not waiting for a decision" };
  if (action === "autorizar_deploy" && c.deploy !== "staging") return { statusCode: 409, body: "nothing in staging to authorize" };
  // A person cannot wave through a deploy whose sensors are red.
  if (action === "autorizar_deploy" && !(c.gates?.reproduced && c.gates?.checksPassed)) return { statusCode: 409, body: "sensors are not green" };
  if (action === "avisar" && c.deploy !== "prod") return { statusCode: 409, body: "notify only after production" };

  const patch: Partial<RequestCase> = {};
  if (action === "autorizar_deploy") patch.deploy = "prod";
  if (action === "assumir" || action === "encerrar") patch.status = "fechado";
  if (action === "reabrir") Object.assign(patch, { verdict: "duvida", deploy: undefined, status: "aberto" });
  // Resume first: it claims the wait atomically, so a double click records and sends only once.
  if (!(await resume(c, action, note))) return { statusCode: 409, body: "case is not waiting for a decision" };
  await patchCase(id, patch, { decision: { at: new Date().toISOString(), by, action, note, seconds, edited: SENDS_TEXT.has(action) ? note?.trim() !== c.suggestedReply?.trim() : undefined }, note: action === "devolver" || action === "reabrir" ? note : undefined });
  return { statusCode: 200, body: JSON.stringify({ ok: true }) };
}
