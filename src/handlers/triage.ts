import { clientContext } from "../lib/context.js";
import { dbConfigured } from "../lib/db.js";
import { investigate } from "../lib/investigate.js";
import { modules } from "../lib/knowledge.js";
import { moduleSlug, triage } from "../lib/model.js";
import { lastSession } from "../lib/posthog.js";
import { reply } from "../lib/notify.js";
import { getCase, patchCase } from "../lib/store.js";
import type { SessionEvidence } from "../lib/types.js";
import { decide } from "../lib/verdict.js";

export async function handler(input: { caseId: string }): Promise<{ caseId: string; canFix: boolean; stale: boolean }> {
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

  // A model failure must not strand the case: it goes to a person with the reason.
  // Reading the product database is optional: if it fails, the triage runs without it.
  if (c.companyId && (await dbConfigured())) {
    const found = await investigate(c).catch((err: unknown) => {
      console.error("database read failed", err);
      return { facts: undefined, reads: [] };
    });
    c.productFacts = found.facts;
    c.dbReads = found.reads;
  }

  const index = await modules();
  const outcome = await triage(c, clientContext(c.client), session, index).catch((err: unknown) => {
    console.error("triage failed", err);
    return { result: undefined, model: "nenhum", first: undefined, error: err instanceof Error ? err.message : String(err) };
  });
  const { result: t, model, first } = outcome;
  const failure = "error" in outcome ? outcome.error : undefined;
  const d = decide(t, process.env.FIX_ENABLED === "true");
  await patchCase(c.id, {
    verdict: d.verdict,
    gates: d.gates,
    session,
    productFacts: c.productFacts,
    dbReads: c.dbReads,
    triageModel: model,
    firstPassKind: first?.kind,
    module: t ? (moduleSlug(t.module, index) ?? t.module) : undefined,
    understood: t?.understood,
    reason: t
      ? t.kind === "bug_claro" && !d.canFix
        ? `${t.reason} Correção automática desligada: uma pessoa decide.`
        : t.reason
      : "O modelo não devolveu uma triagem válida. Uma pessoa precisa olhar.",
    lastError: failure ? `Triagem falhou: ${failure.slice(0, 300)}` : "",
    suggestedReply: t?.suggestedReply,
  });
  // A message that arrived while the model was reading is not in this triage: read again.
  const after = await getCase(c.id);
  if ((after?.messages?.length ?? 0) > (c.messages?.length ?? 0)) return { caseId: c.id, canFix: false, stale: true };

  if (c.source === "concierge" && t && process.env.CONCIERGE_REPLY_URL) {
    const note = [`Entendi: ${t.understood}`, `Classificação: ${d.verdict} (${t.module})`, `Motivo: ${t.reason}`, `Resposta sugerida: ${t.suggestedReply}`].join("\n");
    await reply(c, note).catch((err: unknown) => patchCase(c.id, { lastError: `Nota interna não entregue: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300) }));
  }
  return { caseId: c.id, canFix: d.canFix, stale: false };
}
