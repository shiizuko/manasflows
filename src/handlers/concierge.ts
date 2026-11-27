import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { z } from "zod";
import { clientFromCompanyId } from "../lib/context.js";
import { openOrResume } from "../lib/flow.js";
import { hmacHex, safeEqual } from "../lib/ids.js";
import { secret } from "../lib/secrets.js";

/** Contract for the product side: one POST per customer message in a Concierge conversation. */
const Payload = z.object({
  conversationId: z.string().min(1),
  companyId: z.string().min(1),
  requesterName: z.string().min(1),
  requesterEmail: z.string().email().optional(),
  text: z.string().min(1),
});

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const body = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : (event.body ?? "");
  const key = await secret("concierge-secret");
  const sig = event.headers["x-workflow-signature"];
  if (!key || !sig || !safeEqual(hmacHex(key, body), sig)) return { statusCode: 401, body: "invalid signature" };

  const parsed = Payload.safeParse(JSON.parse(body));
  if (!parsed.success) return { statusCode: 400, body: parsed.error.message };
  const p = parsed.data;
  const result = await openOrResume({
    source: "concierge",
    originRef: p.conversationId,
    client: clientFromCompanyId(p.companyId),
    requester: p.requesterName,
    requesterEmail: p.requesterEmail,
    message: p.text,
  });
  return { statusCode: 200, body: result };
}
