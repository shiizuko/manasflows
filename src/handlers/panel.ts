import type { APIGatewayProxyResultV2 } from "aws-lambda";
import html from "../../panel/index.html";

export async function handler(): Promise<APIGatewayProxyResultV2> {
  return { statusCode: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: html };
}
