import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});
const TTL_MS = 60_000;
const cache = new Map<string, { value: string; at: number }>();

/**
 * Secrets live in SSM Parameter Store (SecureString, free tier) under /workflow-auto/<name>,
 * so they never pass through chat, the template or the repository. A missing or placeholder
 * value reads as "not configured".
 *
 * The cache is short-lived and can be bypassed: a warm Lambda kept an old value forever and
 * rejected Slack's URL check after the secret was corrected (2026-11-30).
 */
export async function secret(name: string, opts: { fresh?: boolean } = {}): Promise<string | undefined> {
  const hit = cache.get(name);
  if (!opts.fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  try {
    const out = await ssm.send(new GetParameterCommand({ Name: `/workflow-auto/${name}`, WithDecryption: true }));
    const value = out.Parameter?.Value?.trim();
    if (!value || value === "unset") {
      cache.delete(name);
      return undefined;
    }
    cache.set(name, { value, at: Date.now() });
    return value;
  } catch (err) {
    if ((err as { name?: string }).name === "ParameterNotFound") return undefined;
    throw err;
  }
}
