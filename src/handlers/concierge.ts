import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { z } from "zod";
import { clientFromCompanyId } from "../lib/context.js";
import { openOrResume } from "../lib/flow.js";
import { verifyTs } from "../lib/ids.js";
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
  const ok = async (fresh: boolean) =>
    verifyTs(await secret("concierge-secret", { fresh }), event.headers["x-workflow-timestamp"], event.headers["x-workflow-signature"], body);
  if (!((await ok(false)) || (await ok(true)))) return { statusCode: 401, body: "invalid signature" };

  const parsed = Payload.safeParse(JSON.parse(body));
  if (!parsed.success) return { statusCode: 400, body: parsed.error.message };
  const p = parsed.data;
  const result = await openOrResume({
    source: "concierge",
    originRef: p.conversationId,
    client: clientFromCompanyId(p.companyId),
    companyId: p.companyId,
    requester: p.requesterName,
    requesterEmail: p.requesterEmail,
    message: p.text,
  });
  return { statusCode: 200, body: result };
}
