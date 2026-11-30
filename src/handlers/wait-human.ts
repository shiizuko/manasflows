import { patchCase } from "../lib/store.js";

/** Stores the task token; the execution stays paused (no cost while waiting) until someone answers. */
export async function handler(input: { caseId: string; taskToken: string }): Promise<void> {
  await patchCase(input.caseId, { taskToken: input.taskToken, waitingFor: "decisao" });
}
