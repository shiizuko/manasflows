import { describe, expect, it } from "vitest";
import { caseId, hmacHex, safeEqual } from "../src/lib/ids.js";
import { buildUserPrompt, needsStrongModel } from "../src/lib/model.js";
import { decide } from "../src/lib/verdict.js";

const t = (kind: "bug_claro" | "duvida" | "ambiguo" | "ja_existe", complexity: "simples" | "complexa" = "simples") => ({ kind, complexity, module: "Pesquisa", understood: "x", reason: "y", suggestedReply: "z" });

describe("decide", () => {
  it("sends a missing triage to a person", () => {
    expect(decide(undefined, true)).toMatchObject({ verdict: "duvida", canFix: false });
  });
  it("never lets the agent fix when the switch is off, even for a clear bug", () => {
    expect(decide(t("bug_claro"), false)).toMatchObject({ verdict: "duvida", canFix: false });
  });
  it("lets the agent try only a clear bug with the switch on", () => {
    expect(decide(t("bug_claro"), true).canFix).toBe(true);
    for (const k of ["duvida", "ambiguo", "ja_existe"] as const) expect(decide(t(k), true).canFix).toBe(false);
  });
  it("maps the remaining kinds to their panel column", () => {
    expect(decide(t("ambiguo"), true).verdict).toBe("ambiguo");
    expect(decide(t("ja_existe"), true).verdict).toBe("existe");
  });
  it("never reports checks as passed at triage time", () => {
    expect(decide(t("bug_claro"), true).gates.checksPassed).toBe(false);
  });
});

describe("ids", () => {
  it("gives the same case id for the same thread", () => {
    expect(caseId("slack", "C1:1.2")).toBe(caseId("slack", "C1:1.2"));
    expect(caseId("slack", "C1:1.2")).not.toBe(caseId("concierge", "C1:1.2"));
  });
  it("compares signatures without accepting a wrong one", () => {
    const sig = hmacHex("s", "body");
    expect(safeEqual(sig, hmacHex("s", "body"))).toBe(true);
    expect(safeEqual(sig, hmacHex("s", "other"))).toBe(false);
    expect(safeEqual(sig, "short")).toBe(false);
  });
});

describe("needsStrongModel", () => {
  it("keeps the cheap answer only for simple cases that go to a person anyway", () => {
    for (const k of ["duvida", "ambiguo", "ja_existe"] as const) expect(needsStrongModel(t(k))).toBe(false);
  });
  it("escalates anything that could authorize an action", () => {
    expect(needsStrongModel(t("bug_claro"))).toBe(true);
  });
  it("escalates what the cheap model calls complex, and a failed first pass", () => {
    expect(needsStrongModel(t("ja_existe", "complexa"))).toBe(true);
    expect(needsStrongModel(undefined)).toBe(true);
  });
});

describe("buildUserPrompt", () => {
  const c = { pk: "CASE#1", id: "1", source: "slack" as const, originRef: "C:1", client: "Elo", requester: "u", message: "o botão não salva", receivedAt: "2026-11-27T10:00:00Z", status: "aberto" as const, decisions: [] };
  it("hands the fast model's reading to the strong model", () => {
    const p = buildUserPrompt(c, "ctx", undefined, t("bug_claro", "complexa"));
    expect(p).toContain("<primeira_leitura");
    expect(p).toContain("categoria: bug_claro");
    expect(p.indexOf("<primeira_leitura")).toBeLessThan(p.indexOf("<pedido"));
  });
  it("leaves it out on the first pass", () => {
    expect(buildUserPrompt(c, "ctx")).not.toContain("<primeira_leitura");
  });
});
