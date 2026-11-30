import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";

export interface ModuleDoc {
  slug: string;
  summary: string;
  text: string;
}

const s3 = new S3Client({});
const TTL_MS = 10 * 60_000;
let cached: { at: number; modules: ModuleDoc[] } | undefined;

/**
 * How each product module behaves, built from the product repository's own docs
 * (scripts/build-knowledge.mjs) and kept in S3 so it is neither committed here nor needs a deploy
 * to refresh. Missing or unreadable: the triage runs without it.
 */
export async function modules(): Promise<ModuleDoc[]> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.modules;
  const bucket = process.env.KNOWLEDGE_BUCKET;
  if (!bucket) return [];
  try {
    const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: "knowledge/knowledge.json" }));
    const parsed = JSON.parse((await out.Body?.transformToString()) ?? "{}") as { modules?: ModuleDoc[] };
    cached = { at: Date.now(), modules: parsed.modules ?? [] };
    return cached.modules;
  } catch (err) {
    console.error("knowledge bundle unavailable", err);
    return [];
  }
}
