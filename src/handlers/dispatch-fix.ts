import { secret } from "../lib/secrets.js";
import { getCase, patchCase } from "../lib/store.js";

/**
 * Asks the fix workflow in the product repository to try a fix. The agent runs there, in a
 * disposable runner with a token that can only push a branch and open a PR; it never merges.
 */
export async function handler(input: { caseId: string; taskToken: string }): Promise<void> {
  const c = await getCase(input.caseId);
  if (!c) throw new Error(`case ${input.caseId} not found`);
  const repo = process.env.FIX_REPO;
  const token = await secret("github-dispatch-token");
  if (!repo || !token) throw new Error("fix workflow is not configured");
  await patchCase(c.id, { taskToken: input.taskToken, waitingFor: "correcao" });

  const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
    body: JSON.stringify({
      event_type: "workflow-auto-fix",
      client_payload: { caseId: c.id, client: c.client, module: c.module ?? "", understood: c.understood ?? "", callbackUrl: process.env.FIX_CALLBACK_URL },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`GitHub refused the dispatch: ${res.status}`);
}
