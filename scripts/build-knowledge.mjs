// Builds the per-module knowledge bundle from a checkout of the product repository.
// Usage: node scripts/build-knowledge.mjs <path-to-unique> <out.json>
// The output is uploaded to S3 and read by the triage; it is never committed here.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [repo, out] = process.argv.slice(2);
if (!repo || !out) throw new Error("usage: build-knowledge.mjs <path-to-unique> <out.json>");

// Internal operations docs: not about product behavior, and not something to hand to a model
// that reads customer text.
const SKIP = new Set(["security-diligence", "posthog", "superadmin", "workspace-kipon", "workspace-demo", "translations"]);

const dir = join(repo, ".claude/skills");
const modules = [];
for (const entry of readdirSync(dir).sort()) {
  if (!entry.endsWith("-knowledge")) continue;
  const slug = entry.replace(/-knowledge$/, "");
  if (SKIP.has(slug)) continue;
  const raw = readFileSync(join(dir, entry, "SKILL.md"), "utf8");
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const description = fm?.[1].match(/^description:\s*([\s\S]*)$/m)?.[1].replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim() ?? "";
  modules.push({ slug, summary: description.slice(0, 220), text: fm ? raw.slice(fm[0].length) : raw });
}
const commit = execSync("git rev-parse --short HEAD", { cwd: repo }).toString().trim();
writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), commit, modules }));
console.log(`${modules.length} modules, ${modules.reduce((n, m) => n + m.text.length, 0)} chars, commit ${commit}`);
