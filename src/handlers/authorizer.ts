import { createRemoteJWKSet, jwtVerify } from "jose";

const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

type Result = { isAuthorized: boolean; context?: { email: string; name: string } };

/**
 * The panel signs people in with Google and sends the ID token on every call. Only a verified
 * account of the company's Workspace domain gets in: `hd` is set by Google for Workspace accounts,
 * so a personal address that merely ends in the domain does not pass.
 */
export async function handler(event: { headers?: Record<string, string | undefined> }): Promise<Result> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const domain = process.env.ALLOWED_DOMAIN;
  const token = event.headers?.authorization?.replace(/^Bearer /, "");
  if (!clientId || !domain || !token) return { isAuthorized: false };
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: clientId });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    if (payload.hd !== domain || payload.email_verified !== true || !email.endsWith(`@${domain}`)) return { isAuthorized: false };
    return { isAuthorized: true, context: { email, name: typeof payload.name === "string" ? payload.name : email } };
  } catch {
    return { isAuthorized: false };
  }
}
