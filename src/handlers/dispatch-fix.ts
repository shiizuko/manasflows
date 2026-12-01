import { EC2Client, StartInstancesCommand } from "@aws-sdk/client-ec2";
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { secret } from "../lib/secrets.js";
import { getCase, patchCase } from "../lib/store.js";

const sqs = new SQSClient({});
const ec2 = new EC2Client({});

/**
 * Asks for a fix attempt. Two runners exist, chosen by FIX_RUNNER:
 * - "vm": the job goes to a queue and the on-demand VM is started; it stops itself when idle.
 *   No GitHub Actions minutes are spent.
 * - "actions": the fix workflow in the product repository is dispatched.
 * Either way the agent only pushes a branch and opens a PR; it never merges.
 */
export async function handler(input: { caseId: string; taskToken: string }): Promise<void> {
  const c = await getCase(input.caseId);
  if (!c) throw new Error(`case ${input.caseId} not found`);
  const payload = { caseId: c.id, client: c.client, module: c.module ?? "", understood: c.understood ?? "" };

  if (process.env.FIX_RUNNER === "vm") {
    const queue = process.env.FIX_QUEUE_URL;
    const instance = process.env.FIX_INSTANCE_ID;
    if (!queue || !instance) throw new Error("fix VM is not configured");
    await patchCase(c.id, { taskToken: input.taskToken, waitingFor: "correcao" });
    await sqs.send(new SendMessageCommand({ QueueUrl: queue, MessageBody: JSON.stringify(payload) }));
    try {
      await ec2.send(new StartInstancesCommand({ InstanceIds: [instance] }));
    } catch (err) {
      // "stopping" cannot be started yet. The job stays queued; the sweeper starts the VM again.
      if ((err as { name?: string }).name !== "IncorrectInstanceState") throw err;
    }
    return;
  }

  const repo = process.env.FIX_REPO;
  const token = await secret("github-dispatch-token");
  if (!repo || !token) throw new Error("fix workflow is not configured");
  await patchCase(c.id, { taskToken: input.taskToken, waitingFor: "correcao" });
  const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
    body: JSON.stringify({ event_type: "workflow-auto-fix", client_payload: { ...payload, callbackUrl: process.env.FIX_CALLBACK_URL } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`GitHub refused the dispatch: ${res.status}`);
}
