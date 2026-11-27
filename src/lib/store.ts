import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { Decision, RequestCase } from "./types.js";

const table = process.env.CASES_TABLE ?? "";
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export async function putCase(c: RequestCase): Promise<void> {
  await db.send(new PutCommand({ TableName: table, Item: c, ConditionExpression: "attribute_not_exists(pk)" }));
}

export async function getCase(id: string): Promise<RequestCase | undefined> {
  const out = await db.send(new GetCommand({ TableName: table, Key: { pk: `CASE#${id}` } }));
  return out.Item as RequestCase | undefined;
}

export async function patchCase(id: string, patch: Partial<RequestCase>, decision?: Decision): Promise<void> {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const sets = Object.entries(patch).map(([k, v], i) => {
    names[`#k${i}`] = k;
    values[`:v${i}`] = v;
    return `#k${i} = :v${i}`;
  });
  if (decision) {
    names["#d"] = "decisions";
    values[":d"] = [decision];
    values[":empty"] = [];
    sets.push("#d = list_append(if_not_exists(#d, :empty), :d)");
  }
  if (sets.length === 0) return;
  await db.send(
    new UpdateCommand({
      TableName: table,
      Key: { pk: `CASE#${id}` },
      UpdateExpression: `SET ${sets.join(", ")}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    }),
  );
}
