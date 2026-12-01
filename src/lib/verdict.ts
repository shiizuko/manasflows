import type { Triage } from "./model.js";
import type { Gates, Verdict } from "./types.js";

const MAP: Record<Triage["kind"], Verdict> = { bug_claro: "duvida", duvida: "duvida", ambiguo: "ambiguo", ja_existe: "existe" };

/**
 * A clear bug is still "duvida" for the panel until a fix exists and its checks pass;
 * `canFix` only says whether the agent may try.
 */
/**
 * The agent may answer on its own only the cheapest class: something the product already does,
 * confirmed against the module's documentation by a model that actually read it. Off by default.
 */
export function canAutoReply(input: { enabled: boolean; verdict: Verdict; readModuleDoc: boolean; suggestedReply?: string }): boolean {
  return input.enabled && input.verdict === "existe" && input.readModuleDoc && Boolean(input.suggestedReply?.trim());
}

export function decide(t: Triage | undefined, fixEnabled: boolean): { verdict: Verdict; gates: Gates; canFix: boolean } {
  const isBug = t?.kind === "bug_claro";
  return {
    verdict: t ? MAP[t.kind] : "duvida",
    gates: { isBug, fixEnabled, reproduced: false, checksPassed: false },
    canFix: isBug && fixEnabled,
  };
}
