import { secret } from "./secrets.js";
import type { SessionEvidence } from "./types.js";

interface HogRow extends Array<unknown> {}

/**
 * Last PostHog session of the requester that started before the message.
 * Returns undefined when PostHog is not configured or the person has no session in the window.
 */
export async function lastSession(email: string, messageAt: string): Promise<SessionEvidence | undefined> {
  const host = process.env.POSTHOG_HOST;
  const project = process.env.POSTHOG_PROJECT_ID;
  const key = await secret("posthog-api-key");
  if (!host || !project || !key) return undefined;

  const query = `
    SELECT properties.$session_id AS sid, min(timestamp) AS start, max(timestamp) AS finish,
           groupUniqArray(20)(properties.$pathname) AS paths,
           countIf(event = '$rageclick') AS rage, countIf(event = '$exception') AS exc
    FROM events
    WHERE person.properties.email = {email}
      AND timestamp <= toDateTime({at}) AND timestamp >= toDateTime({at}) - INTERVAL 24 HOUR
      AND properties.$session_id IS NOT NULL
    GROUP BY sid ORDER BY finish DESC LIMIT 1`;
  const res = await fetch(`${host}/api/projects/${project}/query/`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query, values: { email, at: messageAt.slice(0, 19).replace("T", " ") } } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`PostHog query failed: ${res.status}`);
  const body = (await res.json()) as { results?: HogRow[] };
  const row = body.results?.[0];
  if (!row) return undefined;
  const [sid, start, finish, paths, rage, exc] = row as [string, string, string, string[], number, number];
  return {
    sessionId: sid,
    start,
    end: finish,
    paths: (paths ?? []).filter(Boolean),
    rageclicks: Number(rage),
    exceptions: Number(exc),
    replayUrl: `${host}/project/${project}/replay/${sid}`,
  };
}
