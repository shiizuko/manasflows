import { reply } from "../lib/notify.js";
import { getCase, patchCase } from "../lib/store.js";
import type { Action } from "../lib/types.js";

export async function handler(input: { caseId: string; action: Action; note: string }): Promise<{ caseId: string; action: Action }> {
  const c = await getCase(input.caseId);
  if (!c) throw new Error(`case ${input.caseId} not found`);
  try {
    await reply(c, input.note);
  } catch (err) {
    // The flow sends the case back to the panel; the person must see why the message did not go out.
    await patchCase(c.id, { lastError: `Mensagem não entregue: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300) });
    throw err;
  }
  if (input.action === "perguntar") await patchCase(c.id, { status: "aguardando_cliente", lastError: "" });
  else await patchCase(c.id, { lastError: "", status: "fechado", notified: input.action === "avisar" ? true : c.notified });
  return { caseId: c.id, action: input.action };
}
