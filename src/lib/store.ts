import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { Decision, RequestCase } from "./types.js";

const table = process.env.CASES_TABLE ?? "";
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

export async function putCase(c: RequestCase): Promise<boolean> {
  try {
    await db.send(new PutCommand({ TableName: table, Item: c, ConditionExpression: "attribute_not_exists(pk)" }));
    return true;
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") return false;
    throw err;
  }
}

export async function getCase(id: string): Promise<RequestCase | undefined> {
  const out = await db.send(new GetCommand({ TableName: table, Key: { pk: `CASE#${id}` } }));
  return out.Item as RequestCase | undefined;
}

/** POC volume only: a scan is fine for hundreds of cases; add a GSI before it grows. */
export async function listCases(): Promise<RequestCase[]> {
  const items: RequestCase[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const out = await db.send(new ScanCommand({ TableName: table, ExclusiveStartKey: start }));
    items.push(...((out.Items ?? []) as RequestCase[]));
    start = out.LastEvaluatedKey;
  } while (start);
  return items.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

export async function appendMessage(id: string, text: string): Promise<void> {
  await db.send(
    new UpdateCommand({
      TableName: table,
      Key: { pk: `CASE#${id}` },
      UpdateExpression: "SET #m = list_append(if_not_exists(#m, :empty), :m)",
      ExpressionAttributeNames: { "#m": "messages" },
      ExpressionAttributeValues: { ":m": [{ at: new Date().toISOString(), text }], ":empty": [] },
    }),
  );
}

/** Takes the task token atomically: of two concurrent callers (a double click, a retry) only one gets true. */
export async function claimToken(id: string, token: string): Promise<boolean> {
  try {
    await db.send(
      new UpdateCommand({
        TableName: table,
        Key: { pk: `CASE#${id}` },
        UpdateExpression: "SET taskToken = :none",
        ConditionExpression: "taskToken = :t",
        ExpressionAttributeValues: { ":none": "", ":t": token },
      }),
    );
    return true;
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") return false;
    throw err;
  }
}

export async function patchCase(id: string, patch: Partial<RequestCase>, opts: { decision?: Decision; note?: string } = {}): Promise<void> {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const sets: string[] = [];
  Object.entries(patch).forEach(([k, v], i) => {
    if (v === undefined) return;
    names[`#k${i}`] = k;
    values[`:v${i}`] = v;
    sets.push(`#k${i} = :v${i}`);
  });
  const append = (attr: string, key: string, item: unknown) => {
    names[`#${key}`] = attr;
    values[`:${key}`] = [item];
    values[":empty"] = [];
    sets.push(`#${key} = list_append(if_not_exists(#${key}, :empty), :${key})`);
  };
  if (opts.decision) append("decisions", "d", opts.decision);
  if (opts.note) append("humanNotes", "n", opts.note);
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
