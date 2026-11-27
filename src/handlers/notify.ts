import { reply } from "../lib/notify.js";
import { getCase, patchCase } from "../lib/store.js";
import type { Action } from "../lib/types.js";

export async function handler(input: { caseId: string; action: Action; note: string }): Promise<{ caseId: string; action: Action }> {
  const c = await getCase(input.caseId);
  if (!c) throw new Error(`case ${input.caseId} not found`);
  await reply(c, input.note);
  if (input.action === "perguntar") await patchCase(c.id, { status: "aguardando_cliente" });
  else await patchCase(c.id, { status: "fechado", notified: input.action === "avisar" ? true : c.notified });
  return { caseId: c.id, action: input.action };
}
