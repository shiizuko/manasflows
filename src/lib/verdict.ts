import type { Triage } from "./model.js";
import type { Gates, Verdict } from "./types.js";

const MAP: Record<Triage["kind"], Verdict> = { bug_claro: "duvida", duvida: "duvida", ambiguo: "ambiguo", ja_existe: "existe" };

/**
 * A clear bug is still "duvida" for the panel until a fix exists and its checks pass;
 * `canFix` only says whether the agent may try.
 */
export function decide(t: Triage | undefined, fixEnabled: boolean): { verdict: Verdict; gates: Gates; canFix: boolean } {
  const isBug = t?.kind === "bug_claro";
  return {
    verdict: t ? MAP[t.kind] : "duvida",
    gates: { isBug, fixEnabled, reproduced: false, checksPassed: false },
    canFix: isBug && fixEnabled,
  };
}
