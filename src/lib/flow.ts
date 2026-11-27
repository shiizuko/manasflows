import { SendTaskSuccessCommand, SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { caseId } from "./ids.js";
import { getCase, patchCase, putCase } from "./store.js";
import type { Action, RequestCase } from "./types.js";

const sfn = new SFNClient({});

export async function resume(c: RequestCase, action: Action, note?: string): Promise<void> {
  if (!c.taskToken) throw new Error(`case ${c.id} is not waiting`);
  await patchCase(c.id, { taskToken: "" });
  await sfn.send(new SendTaskSuccessCommand({ taskToken: c.taskToken, output: JSON.stringify({ caseId: c.id, action, note: note ?? "" }) }));
}

type Incoming = Pick<RequestCase, "source" | "originRef" | "client" | "requester" | "requesterEmail" | "message">;

/**
 * A new origin thread opens a case. A new message on a thread whose case is waiting for the
 * requester goes back to triage as extra context; anything else on a known thread is ignored.
 */
export async function openOrResume(input: Incoming): Promise<"opened" | "resumed" | "ignored"> {
  const id = caseId(input.source, input.originRef);
  const created = await putCase({
    ...input,
    pk: `CASE#${id}`,
    id,
    receivedAt: new Date().toISOString(),
    status: "aberto",
    decisions: [],
  });
  if (created) {
    await sfn.send(new StartExecutionCommand({ stateMachineArn: process.env.STATE_MACHINE_ARN, name: id, input: JSON.stringify({ caseId: id }) }));
    return "opened";
  }
  const existing = await getCase(id);
  if (existing?.status === "aguardando_cliente" && existing.taskToken && input.message !== existing.message) {
    await patchCase(id, { status: "aberto" }, { note: `Resposta de quem pediu: ${input.message}` });
    await resume(existing, "devolver", input.message);
    return "resumed";
  }
  return "ignored";
}
