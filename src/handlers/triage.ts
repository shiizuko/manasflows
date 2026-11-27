import { clientContext } from "../lib/context.js";
import { triage } from "../lib/model.js";
import { lastSession } from "../lib/posthog.js";
import { getCase, patchCase } from "../lib/store.js";
import type { SessionEvidence } from "../lib/types.js";
import { decide } from "../lib/verdict.js";

export async function handler(input: { caseId: string }): Promise<{ caseId: string; canFix: boolean }> {
  const c = await getCase(input.caseId);
  if (!c) throw new Error(`case ${input.caseId} not found`);

  let session: SessionEvidence | undefined;
  if (c.requesterEmail) {
    // Evidence is optional: a PostHog outage must not block triage.
    session = await lastSession(c.requesterEmail, c.receivedAt).catch((err) => {
      console.error("posthog lookup failed", err);
      return undefined;
    });
  }

  const { result: t, model, first } = await triage(c, clientContext(c.client), session);
  const d = decide(t, process.env.FIX_ENABLED === "true");
  await patchCase(c.id, {
    verdict: d.verdict,
    gates: d.gates,
    session,
    triageModel: model,
    firstPassKind: first?.kind,
    module: t?.module,
    understood: t?.understood,
    reason: t
      ? t.kind === "bug_claro" && !d.canFix
        ? `${t.reason} Correção automática desligada: uma pessoa decide.`
        : t.reason
      : "O modelo não devolveu uma triagem válida. Uma pessoa precisa olhar.",
    suggestedReply: t?.suggestedReply,
  });
  return { caseId: c.id, canFix: d.canFix };
}
