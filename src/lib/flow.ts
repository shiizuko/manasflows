import { SendTaskSuccessCommand, SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { caseId } from "./ids.js";
import { appendMessage, claimToken, getCase, patchCase, putCase } from "./store.js";
import type { Action, RequestCase } from "./types.js";

const sfn = new SFNClient({});

/** Resumes the paused execution. Returns false when someone else already did (double click, retry). */
export async function resume(c: RequestCase, action: Action, note?: string): Promise<boolean> {
  if (!c.taskToken || !(await claimToken(c.id, c.taskToken))) return false;
  await sfn.send(new SendTaskSuccessCommand({ taskToken: c.taskToken, output: JSON.stringify({ caseId: c.id, action, note: note ?? "" }) }));
  return true;
}

async function start(id: string, name: string): Promise<void> {
  await sfn.send(new StartExecutionCommand({ stateMachineArn: process.env.STATE_MACHINE_ARN, name, input: JSON.stringify({ caseId: id }) }));
}

type Incoming = Pick<RequestCase, "source" | "originRef" | "client" | "companyId" | "requester" | "requesterEmail" | "message">;
export type Outcome = "opened" | "reopened" | "resumed" | "appended" | "ignored";

/**
 * One origin thread is one request. The first message opens the case; later ones are added to
 * it and the request is read again as a whole, because people often describe one problem over
 * several messages. A message on a closed case reopens it.
 */
export async function openOrResume(input: Incoming): Promise<Outcome> {
  const id = caseId(input.source, input.originRef);
  const now = new Date().toISOString();
  const created = await putCase({
    ...input,
    pk: `CASE#${id}`,
    id,
    receivedAt: now,
    messages: [{ at: now, text: input.message }],
    status: "aberto",
    decisions: [],
  });
  if (created) {
    await start(id, id);
    return "opened";
  }

  const existing = await getCase(id);
  if (!existing) return "ignored";
  // The same event delivered twice (Slack retries) must not count as a second message.
  if (existing.messages?.at(-1)?.text === input.message) return "ignored";
  await appendMessage(id, input.message);

  if (existing.status === "fechado") {
    await patchCase(id, { status: "aberto", notified: false });
    await start(id, `${id}-${Date.now()}`);
    return "reopened";
  }
  if (existing.waitingFor === "decisao" && (await resume(existing, "nova_mensagem"))) {
    if (existing.status === "aguardando_cliente") await patchCase(id, { status: "aberto" });
    return "resumed";
  }
  // Still settling or being triaged: the triage notices the new message and reads again.
  return "appended";
}
