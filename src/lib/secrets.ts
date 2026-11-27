import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});
const cache = new Map<string, string>();

/**
 * Secrets live in SSM Parameter Store (SecureString, free tier) under /workflow-auto/<name>,
 * so they never pass through chat, the template or the repository. A missing or placeholder
 * value reads as "not configured".
 */
export async function secret(name: string): Promise<string | undefined> {
  const hit = cache.get(name);
  if (hit) return hit;
  try {
    const out = await ssm.send(new GetParameterCommand({ Name: `/workflow-auto/${name}`, WithDecryption: true }));
    const value = out.Parameter?.Value?.trim();
    if (!value || value === "unset") return undefined;
    cache.set(name, value);
    return value;
  } catch (err) {
    if ((err as { name?: string }).name === "ParameterNotFound") return undefined;
    throw err;
  }
}
