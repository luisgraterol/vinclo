import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { dynamo } from './aws';
import { applyOp, newProperty, type Op, type Property } from './onboarding';

const TABLE = process.env.OPS_TABLE_NAME || 'vinclo-ops';
const PK = 'PROPERTY';

/** Today in the markets' time zone (Miami and Nashville), as YYYY-MM-DD. */
export function todayET(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

export async function listProperties(): Promise<Property[]> {
  const res = await dynamo().send(
    new QueryCommand({ TableName: TABLE, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': PK } }),
  );
  const items = (res.Items ?? []).map((i) => i.data as Property);
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getProperty(id: string): Promise<Property | null> {
  const res = await dynamo().send(new GetCommand({ TableName: TABLE, Key: { pk: PK, sk: id } }));
  return (res.Item?.data as Property) ?? null;
}

async function put(p: Property, expectedVersion?: number): Promise<void> {
  await dynamo().send(
    new PutCommand({
      TableName: TABLE,
      Item: { pk: PK, sk: p.id, data: p },
      ...(expectedVersion === undefined
        ? { ConditionExpression: 'attribute_not_exists(pk)' }
        : {
            ConditionExpression: '#d.version = :v', // "data" is a DynamoDB reserved word
            ExpressionAttributeNames: { '#d': 'data' },
            ExpressionAttributeValues: { ':v': expectedVersion },
          }),
    }),
  );
}

export async function createProperty(input: Parameters<typeof newProperty>[0], by: string): Promise<Property> {
  const p = newProperty(input, randomUUID().slice(0, 8), by);
  await put(p);
  return p;
}

/** Applies one operation. A concurrent edit fails the version check (ConditionalCheckFailedException). */
export async function updateProperty(id: string, op: Op, by: string): Promise<Property | null> {
  const current = await getProperty(id);
  if (!current) return null;
  const next = { ...applyOp(current, op, by, todayET()), version: current.version + 1 };
  await put(next, current.version);
  return next;
}
