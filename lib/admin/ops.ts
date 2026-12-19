import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { dynamo } from './aws';
import { newOwner, newProperty, todayIn, type Lang, type Owner, type Property } from './model';
import { applyEntryOp, newEntry, type Entry, type EntryOp, type NewEntry } from './entries';
import { applyOp, newOnboarding, type Onboarding, type Op } from './onboarding';
import { applyFridayStatus, FridayError, newFriday, routineMonday, type FridayData, type FridayFile, type FridayStatus } from './friday';
import type { EditRequest, NewPropertyRequest } from './parse';
import { applyMonthlyStatus, MonthlyError, newMonthly, routineMonth, type MonthlyData, type MonthlyFile, type MonthlyStatus } from './monthly';
import { routineId } from './routines';

const TABLE = process.env.OPS_TABLE_NAME || 'vinclo-ops';
// One table, one partition per record type: pk = type, sk = id (an onboarding's id is its property's id).
const OWNER = 'OWNER';
const PROPERTY = 'PROPERTY';
const ONBOARDING = 'ONBOARDING';
const ENTRY = 'ENTRY'; // sk = <propertyId>#<entryId>
const ROUTINE = 'ROUTINE'; // sk = <routine id>, see routineId()
const MONTHLY = 'MONTHLY'; // sk = <propertyId>#<YYYY-MM>: one Monthly Owner Report per property and month
const FRIDAY = 'FRIDAY'; // sk = <propertyId>#<weekEnd>: one Friday File per property and week

/** Today for the lists that mix markets, as YYYY-MM-DD. For one property use todayIn(market). */
export function todayET(now = new Date()): string {
  return todayIn('miami', now);
}

async function list<T>(pk: string): Promise<T[]> {
  const res = await dynamo().send(
    new QueryCommand({ TableName: TABLE, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk } }),
  );
  return (res.Items ?? []).map((i) => i.data as T);
}

async function get<T>(pk: string, sk: string): Promise<T | null> {
  const res = await dynamo().send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }));
  return (res.Item?.data as T) ?? null;
}

const newestFirst = <T extends { createdAt: string }>(a: T[]) => a.sort((x, y) => y.createdAt.localeCompare(x.createdAt));

export const listOwners = async () => newestFirst(await list<Owner>(OWNER));
export const listProperties = async () => newestFirst(await list<Property>(PROPERTY));
export const listOnboardings = () => list<Onboarding>(ONBOARDING);
export const getOwner = (id: string) => get<Owner>(OWNER, id);
export const getProperty = (id: string) => get<Property>(PROPERTY, id);
export const getOnboarding = (propertyId: string) => get<Onboarding>(ONBOARDING, propertyId);

const put = (pk: string, sk: string, data: object) => ({
  Put: { TableName: TABLE, Item: { pk, sk, data }, ConditionExpression: 'attribute_not_exists(pk)' },
});

/** Creates the property and its onboarding (and the owner, when new) in one transaction. */
export async function createProperty(req: NewPropertyRequest, by: string): Promise<{ propertyId: string } | 'owner_not_found'> {
  const items: ReturnType<typeof put>[] = [];
  let ownerId: string;
  if ('id' in req.owner) {
    if (!(await getOwner(req.owner.id))) return 'owner_not_found';
    ownerId = req.owner.id;
  } else {
    const owner = newOwner(req.owner.create, randomUUID().slice(0, 8));
    ownerId = owner.id;
    items.push(put(OWNER, owner.id, owner));
  }
  const property = newProperty(req.property, randomUUID().slice(0, 8), ownerId);
  items.push(put(PROPERTY, property.id, property), put(ONBOARDING, property.id, newOnboarding(property.id, req.express, by)));
  await dynamo().send(new TransactWriteCommand({ TransactItems: items }));
  return { propertyId: property.id };
}

/** Applies one operation to a property's onboarding. A concurrent edit fails the version check. */
export async function updateOnboarding(propertyId: string, op: Op, by: string): Promise<Onboarding | null> {
  const [current, property] = await Promise.all([getOnboarding(propertyId), getProperty(propertyId)]);
  if (!current || !property) return null;
  const next = { ...applyOp(current, op, by, todayIn(property.market)), version: current.version + 1 };
  await dynamo().send(
    new PutCommand({
      TableName: TABLE,
      Item: { pk: ONBOARDING, sk: propertyId, data: next },
      ConditionExpression: '#d.version = :v', // "data" is a DynamoDB reserved word
      ExpressionAttributeNames: { '#d': 'data' },
      ExpressionAttributeValues: { ':v': current.version },
    }),
  );
  return next;
}

/** Updates a property and its owner together. Either record changing under us fails the version check. */
export async function updateDetails(propertyId: string, req: EditRequest): Promise<'not_found' | 'ok'> {
  const property = await getProperty(propertyId);
  const owner = property ? await getOwner(property.ownerId) : null;
  if (!property || !owner) return 'not_found';
  const put = (pk: string, sk: string, data: { version: number }, was: number) => ({
    Put: {
      TableName: TABLE,
      Item: { pk, sk, data },
      ConditionExpression: '#d.version = :v', // "data" is a DynamoDB reserved word
      ExpressionAttributeNames: { '#d': 'data' },
      ExpressionAttributeValues: { ':v': was },
    },
  });
  const nextProperty = { ...property, ...req.property, version: property.version + 1 };
  const nextOwner = { ...owner, ...req.owner, name: `${req.owner.firstName} ${req.owner.lastName}`, version: owner.version + 1 };
  // Optional fields that were cleared must disappear, not keep their old value.
  for (const k of ['unit', 'neighborhood', 'bedrooms', 'bathrooms', 'halfBaths', 'approvalLimit', 'priceFloor'] as const) if (req.property[k] === undefined) delete nextProperty[k];
  for (const k of ['email', 'phone'] as const) if (req.owner[k] === undefined) delete nextOwner[k];
  await dynamo().send(new TransactWriteCommand({ TransactItems: [put(PROPERTY, property.id, nextProperty, property.version), put(OWNER, owner.id, nextOwner, owner.version)] }));
  return 'ok';
}

/** Every entry, newest first. Fine for the volume of a small portfolio; page it when it grows. */
export async function listEntries(propertyId?: string): Promise<Entry[]> {
  const res = await dynamo().send(
    new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: propertyId ? 'pk = :pk AND begins_with(sk, :p)' : 'pk = :pk',
      ExpressionAttributeValues: propertyId ? { ':pk': ENTRY, ':p': `${propertyId}#` } : { ':pk': ENTRY },
    }),
  );
  return (res.Items ?? []).map((i) => i.data as Entry).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createEntry(propertyId: string, input: NewEntry, by: string): Promise<Entry | null> {
  if (!(await getProperty(propertyId))) return null;
  const entry = newEntry(input, propertyId, randomUUID().slice(0, 8), by);
  await dynamo().send(new PutCommand({ TableName: TABLE, Item: { pk: ENTRY, sk: `${propertyId}#${entry.id}`, data: entry }, ConditionExpression: 'attribute_not_exists(pk)' }));
  return entry;
}

export async function updateEntry(propertyId: string, id: string, op: EntryOp, receipt?: string): Promise<Entry | null> {
  const sk = `${propertyId}#${id}`;
  const current = await get<Entry>(ENTRY, sk);
  if (!current) return null;
  const next = { ...applyEntryOp(current, op, receipt), version: current.version + 1 };
  await dynamo().send(
    new PutCommand({
      TableName: TABLE,
      Item: { pk: ENTRY, sk, data: next },
      ConditionExpression: '#d.version = :v', // "data" is a DynamoDB reserved word
      ExpressionAttributeNames: { '#d': 'data' },
      ExpressionAttributeValues: { ':v': current.version },
    }),
  );
  return next;
}

/** Ids of the routines marked done. Small by nature: a few per property per week. */
export async function listRoutineDone(): Promise<string[]> {
  const rows = await list<{ id: string; done: boolean }>(ROUTINE);
  return rows.filter((r) => r.done).map((r) => r.id);
}

export async function setRoutine(id: string, done: boolean, by: string): Promise<void> {
  await dynamo().send(new PutCommand({ TableName: TABLE, Item: { pk: ROUTINE, sk: id, data: { id, done, by, at: new Date().toISOString() } } }));
}

// ---- Friday File

export const getFriday = (propertyId: string, weekEnd: string) => get<FridayFile>(FRIDAY, `${propertyId}#${weekEnd}`);

export async function listFridays(weekEnd: string): Promise<FridayFile[]> {
  return (await list<FridayFile>(FRIDAY)).filter((f) => f.weekEnd === weekEnd);
}

const putFriday = (f: FridayFile, expected: number | null) =>
  dynamo().send(
    new PutCommand({
      TableName: TABLE,
      Item: { pk: FRIDAY, sk: `${f.propertyId}#${f.weekEnd}`, data: f },
      ...(expected === null
        ? { ConditionExpression: 'attribute_not_exists(pk)' }
        : { ConditionExpression: '#d.version = :v', ExpressionAttributeNames: { '#d': 'data' }, ExpressionAttributeValues: { ':v': expected } }),
    }),
  );

/** Saves the draft content. The first save creates the file; a sent file is final. */
export async function saveFriday(propertyId: string, weekEnd: string, data: FridayData, by: string): Promise<FridayFile> {
  const current = await getFriday(propertyId, weekEnd);
  if (!current) {
    const created = newFriday(propertyId, weekEnd, data, by);
    await putFriday(created, null);
    return created;
  }
  if (current.status === 'sent') throw new FridayError('already_sent');
  const next: FridayFile = { ...current, data, by, updatedAt: new Date().toISOString(), version: current.version + 1 };
  await putFriday(next, current.version);
  return next;
}

/** draft -> ready -> sent. Ready closes "Prepare the Friday File" and sent closes "Send the Friday File" for that week. */
export async function changeFridayStatus(propertyId: string, weekEnd: string, status: FridayStatus, by: string): Promise<FridayFile | null> {
  const current = await getFriday(propertyId, weekEnd);
  if (!current) return null;
  const next = { ...applyFridayStatus(current, status), version: current.version + 1, by };
  await putFriday(next, current.version);
  const period = routineMonday(weekEnd);
  await setRoutine(routineId('prepFriday', period, propertyId), status !== 'draft', by);
  await setRoutine(routineId('sendFriday', period, propertyId), status === 'sent', by);
  return next;
}

// ---- Monthly Owner Report

export const getMonthly = (propertyId: string, month: string) => get<MonthlyFile>(MONTHLY, `${propertyId}#${month}`);

export async function listMonthlies(month: string): Promise<MonthlyFile[]> {
  return (await list<MonthlyFile>(MONTHLY)).filter((f) => f.month === month);
}

const putMonthly = (f: MonthlyFile, expected: number | null) =>
  dynamo().send(
    new PutCommand({
      TableName: TABLE,
      Item: { pk: MONTHLY, sk: `${f.propertyId}#${f.month}`, data: f },
      ...(expected === null
        ? { ConditionExpression: 'attribute_not_exists(pk)' }
        : { ConditionExpression: '#d.version = :v', ExpressionAttributeNames: { '#d': 'data' }, ExpressionAttributeValues: { ':v': expected } }),
    }),
  );

/** Saves the draft. The first save creates the report; a sent one is final. */
export async function saveMonthly(propertyId: string, month: string, lang: Lang, data: MonthlyData, by: string): Promise<MonthlyFile> {
  const current = await getMonthly(propertyId, month);
  if (!current) {
    const created = newMonthly(propertyId, month, lang, data, by);
    await putMonthly(created, null);
    return created;
  }
  if (current.status === 'sent') throw new MonthlyError('already_sent');
  const next: MonthlyFile = { ...current, lang, data, by, updatedAt: new Date().toISOString(), version: current.version + 1 };
  await putMonthly(next, current.version);
  return next;
}

/** draft -> ready -> sent. Sending closes "Monthly Performance Report" for that property (the invoice is its own routine). */
export async function changeMonthlyStatus(propertyId: string, month: string, status: MonthlyStatus, by: string): Promise<MonthlyFile | null> {
  const current = await getMonthly(propertyId, month);
  if (!current) return null;
  const next = { ...applyMonthlyStatus(current, status), version: current.version + 1, by };
  await putMonthly(next, current.version);
  if (status === 'sent') await setRoutine(routineId('monthlyReport', routineMonth(month), propertyId), true, by);
  return next;
}

// ---- One property's reports (for its page)

async function listFor<T>(pk: string, propertyId: string): Promise<T[]> {
  const res = await dynamo().send(new QueryCommand({ TableName: TABLE, KeyConditionExpression: 'pk = :pk AND begins_with(sk, :p)', ExpressionAttributeValues: { ':pk': pk, ':p': `${propertyId}#` } }));
  return (res.Items ?? []).map((i) => i.data as T);
}
export const listFridaysFor = (propertyId: string) => listFor<FridayFile>(FRIDAY, propertyId);
export const listMonthliesFor = (propertyId: string) => listFor<MonthlyFile>(MONTHLY, propertyId);
