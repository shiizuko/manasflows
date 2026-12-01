import type { APIGatewayProxyResultV2 } from "aws-lambda";
import html from "../../panel/index.html";

const page = html.replaceAll("__GOOGLE_CLIENT_ID__", process.env.GOOGLE_CLIENT_ID ?? "").replaceAll("__ALLOWED_DOMAIN__", process.env.ALLOWED_DOMAIN ?? "");

/** The page itself is public and holds no data; every data call needs a signed-in company account. */
export async function handler(): Promise<APIGatewayProxyResultV2> {
  return { statusCode: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: page };
}
