import { describe, expect, it } from "vitest";
import { caseId, hmacHex, safeEqual, signTs, verifyTs } from "../src/lib/ids.js";
import { buildUserPrompt, moduleSlug, nextTier } from "../src/lib/model.js";
import { checkSql } from "../src/lib/db.js";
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
  it("never reports the defect as reproduced or the checks as passed at triage time", () => {
    expect(decide(t("bug_claro"), true).gates.reproduced).toBe(false);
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

describe("verifyTs", () => {
  const now = () => String(Math.floor(Date.now() / 1000));
  it("accepts a fresh signature and refuses a changed body or a wrong secret", () => {
    const ts = now();
    const sig = signTs("s", ts, "body");
    expect(verifyTs("s", ts, sig, "body")).toBe(true);
    expect(verifyTs("s", ts, sig, "other")).toBe(false);
    expect(verifyTs("x", ts, sig, "body")).toBe(false);
  });
  it("refuses a signature older than five minutes, and missing parts", () => {
    const old = String(Math.floor(Date.now() / 1000) - 600);
    expect(verifyTs("s", old, signTs("s", old, "body"), "body")).toBe(false);
    expect(verifyTs(undefined, now(), "x", "body")).toBe(false);
    expect(verifyTs("s", undefined, undefined, "body")).toBe(false);
  });
});

describe("nextTier", () => {
  it("keeps the cheap answer for simple cases that go to a person anyway", () => {
    for (const k of ["duvida", "ambiguo"] as const) expect(nextTier("fast", t(k))).toBeUndefined();
  });
  it("has the middle model check a cheap 'já existe' against the module docs", () => {
    expect(nextTier("fast", t("ja_existe"))).toBe("mid");
    expect(nextTier("mid", t("ja_existe"))).toBeUndefined();
  });
  it("sends complex cases to the middle model, not the strong one", () => {
    expect(nextTier("fast", t("ambiguo", "complexa"))).toBe("mid");
    expect(nextTier("mid", t("ambiguo", "complexa"))).toBeUndefined();
  });
  it("always has the strong model confirm anything that could authorize an action", () => {
    expect(nextTier("fast", t("bug_claro"))).toBe("strong");
    expect(nextTier("mid", t("bug_claro"))).toBe("strong");
  });
  it("climbs one tier when a model returns nothing, and stops at the top", () => {
    expect(nextTier("fast", undefined)).toBe("mid");
    expect(nextTier("mid", undefined)).toBe("strong");
    expect(nextTier("strong", undefined)).toBeUndefined();
    expect(nextTier("strong", t("bug_claro"))).toBeUndefined();
  });
});

describe("buildUserPrompt", () => {
  const c = { pk: "CASE#1", id: "1", source: "slack" as const, originRef: "C:1", client: "Elo", requester: "u", message: "o botão não salva", messages: [{ at: "2026-11-27T10:00:00Z", text: "o botão não salva" }, { at: "2026-11-27T10:00:20Z", text: "é no celular, no passo 3" }], receivedAt: "2026-11-27T10:00:00Z", status: "aberto" as const, decisions: [] };
  it("hands the fast model's reading to the strong model", () => {
    const p = buildUserPrompt(c, "ctx", undefined, t("bug_claro", "complexa"));
    expect(p).toContain("<primeira_leitura");
    expect(p).toContain("categoria: bug_claro");
    expect(p.indexOf("<primeira_leitura")).toBeLessThan(p.indexOf("<pedido"));
  });
  it("gives the model every message of the request, in order", () => {
    const p = buildUserPrompt(c, "ctx");
    expect(p).toContain('mensagens="2"');
    expect(p.indexOf("o botão não salva")).toBeLessThan(p.indexOf("é no celular, no passo 3"));
  });
  it("lists the modules for every tier and adds the module docs only when given", () => {
    const index = [{ slug: "jornada", summary: "onboarding", text: "DOC DA JORNADA" }];
    const firstPass = buildUserPrompt(c, "ctx", undefined, undefined, { index });
    expect(firstPass).toContain("jornada: onboarding");
    expect(firstPass).not.toContain("DOC DA JORNADA");
    expect(buildUserPrompt(c, "ctx", undefined, t("ja_existe"), { index, doc: index[0] })).toContain("DOC DA JORNADA");
  });
  it("leaves it out on the first pass", () => {
    expect(buildUserPrompt(c, "ctx")).not.toContain("<primeira_leitura");
  });
});

describe("moduleSlug", () => {
  const index = ["rituals", "ciclo-elo", "results", "objectives"].map((slug) => ({ slug, summary: "", text: "" }));
  it("keeps a slug from the list and maps Portuguese names to it", () => {
    expect(moduleSlug("rituals", index)).toBe("rituals");
    expect(moduleSlug("Rituais", index)).toBe("rituals");
    expect(moduleSlug("Performa", index)).toBe("ciclo-elo");
    expect(moduleSlug("metas e acordos", index)).toBe("results");
  });
  it("returns undefined for a name it cannot place", () => {
    expect(moduleSlug("desconhecido", index)).toBeUndefined();
    expect(moduleSlug("survey", index)).toBeUndefined();
    expect(moduleSlug(undefined, index)).toBeUndefined();
  });
});

describe("checkSql", () => {
  it("accepts one read statement", () => {
    expect(checkSql("select * from manasflows.pessoas")).toBeUndefined();
    expect(checkSql("WITH x AS (select 1) select * from x;")).toBeUndefined();
  });
  it("refuses writes, several statements and empty input", () => {
    expect(checkSql("update manasflows.scope set company_id = null")).toBe("só SELECT");
    expect(checkSql("select 1; delete from x")).toBe("uma consulta por vez");
    expect(checkSql("  ")).toBe("consulta vazia");
  });
});
