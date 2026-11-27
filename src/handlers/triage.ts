import { getCase, patchCase } from "../lib/store.js";
import type { Verdict } from "../lib/types.js";

/**
 * Decides whether the agent may act. Not implemented yet: until the model call and the
 * reproduction step exist, every case goes to a person ("duvida"), which is the safe default.
 */
export async function handler(input: { caseId: string }): Promise<{ caseId: string; verdict: Verdict }> {
  const c = await getCase(input.caseId);
  if (!c) throw new Error(`case ${input.caseId} not found`);
  const verdict: Verdict = "duvida";
  await patchCase(c.id, {
    verdict,
    gates: { isBug: false, reproduced: false, checksPassed: false },
    reason: "Triagem automática ainda não implementada: todo pedido vai para o painel.",
  });
  return { caseId: c.id, verdict };
}
