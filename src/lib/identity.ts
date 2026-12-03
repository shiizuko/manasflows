import { Sha256 } from "@aws-crypto/sha256-js";
import { SignatureV4 } from "@smithy/signature-v4";
import { rename, stat, writeFile } from "node:fs/promises";

// The Anthropic SDK exchanges the JWT in ANTHROPIC_IDENTITY_TOKEN_FILE for an access token and
// rereads the file whenever it exchanges again. This keeps that file holding a fresh token issued
// by AWS STS for the function's own role, so no Anthropic key is stored anywhere.
// STS is called over its query API, signed by hand, because GetWebIdentityToken is newer than the
// AWS SDK the Lambda runtime ships.
const LIFETIME_S = 900;
const RENEW_AFTER_MS = 10 * 60 * 1000;

async function webIdentityToken(audience: string): Promise<string> {
  const region = process.env.AWS_REGION ?? "us-east-1";
  const host = `sts.${region}.amazonaws.com`;
  const body = new URLSearchParams({
    Action: "GetWebIdentityToken",
    Version: "2011-06-15",
    "Audience.member.1": audience,
    SigningAlgorithm: "RS256",
    DurationSeconds: String(LIFETIME_S),
  }).toString();
  const signer = new SignatureV4({
    service: "sts",
    region,
    sha256: Sha256,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "",
      sessionToken: process.env.AWS_SESSION_TOKEN,
    },
  });
  const signed = await signer.sign({
    method: "POST",
    protocol: "https:",
    hostname: host,
    path: "/",
    headers: { host, "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
    body,
  });
  const res = await fetch(`https://${host}/`, { method: "POST", headers: signed.headers as Record<string, string>, body });
  const xml = await res.text();
  const token = /<WebIdentityToken>([^<]+)<\/WebIdentityToken>/.exec(xml)?.[1];
  if (!res.ok || !token) throw new Error(`STS GetWebIdentityToken failed: ${res.status} ${xml.replace(/\s+/g, " ").slice(0, 300)}`);
  return token;
}

/** Writes a fresh identity token when the current one is missing or close to expiring. */
export async function refreshIdentityToken(): Promise<void> {
  const file = process.env.ANTHROPIC_IDENTITY_TOKEN_FILE;
  if (!file) return;
  const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (age < RENEW_AFTER_MS) return;
  const token = await webIdentityToken("https://api.anthropic.com");
  // The SDK refuses a token file other users can read.
  await writeFile(`${file}.tmp`, token, { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}
