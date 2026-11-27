import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { listCases } from "../lib/store.js";

export async function handler(_event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const cases = (await listCases()).map(({ taskToken, pk, ...rest }) => ({ ...rest, waiting: Boolean(taskToken) }));
  return { statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(cases) };
}
