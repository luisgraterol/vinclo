import { QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import {
  DescribeExecutionCommand,
  DescribeStateMachineCommand,
  GetExecutionHistoryCommand,
  ListExecutionsCommand,
  type HistoryEvent as SfnEvent,
} from '@aws-sdk/client-sfn';
import { DOWNSTREAM_BUCKET, REGION, TABLE_NAME, dynamo, pipelineArn, s3, stepFunctions } from './aws';
import { CALLSHEET_STATS_KEY, parseCallSheet } from './callsheet';
import { isAlertOf, isFailed, stageOrder, stagesFromHistory, withAcks, type HistoryEvent } from './runs';
import { nextPipelineRun } from './time';
import type { AlertItem, CallSheet, Run, RunStatus, Snapshot } from './types';

const PARTITION = 'ALERT';
const RUN_ACK_PARTITION = 'RUN_ACK'; // sk = execution name
const RUN_ACK_TTL_DAYS = 90; // as long as Step Functions keeps a finished run
const RUNS_SHOWN = 8;
const HISTORY_PAGES = 5;

function message(err: unknown): string {
  return err instanceof Error ? err.name : 'unknown error';
}

export async function listAlerts(limit = 100): Promise<AlertItem[]> {
  const res = await dynamo().send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': PARTITION },
      ScanIndexForward: false, // newest first
      Limit: limit,
    }),
  );
  return (res.Items ?? []).map((i) => ({
    sk: i.sk,
    id: i.id,
    ts: i.ts,
    kind: i.kind,
    severity: i.severity,
    title: i.title,
    detail: i.detail ?? '',
    links: i.links ?? [],
    status: i.status === 'acknowledged' ? 'acknowledged' : 'open',
    ackedBy: i.acked_by,
    ackedAt: i.acked_at,
  }));
}

export async function acknowledgeAlert(sk: string, email: string): Promise<void> {
  await dynamo().send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { pk: PARTITION, sk },
      UpdateExpression: 'SET #s = :ack, acked_by = :by, acked_at = :at',
      ConditionExpression: 'attribute_exists(pk)',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: {
        ':ack': 'acknowledged',
        ':by': email,
        ':at': new Date().toISOString(),
      },
    }),
  );
}

function executionUrl(executionArn: string): string {
  return (
    `https://${REGION}.console.aws.amazon.com/states/home?region=${REGION}` +
    `#/v2/executions/details/${executionArn}`
  );
}

/** Run name -> who acknowledged it. */
async function listRunAcks(): Promise<Map<string, string | undefined>> {
  const res = await dynamo().send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': RUN_ACK_PARTITION },
    }),
  );
  return new Map((res.Items ?? []).map((i) => [i.sk as string, i.acked_by as string | undefined]));
}

/** Acknowledges a failed run and its open pipeline alert. False when the run did not fail. */
export async function acknowledgeRun(name: string, email: string): Promise<boolean> {
  const machine = pipelineArn();
  if (!machine) throw new Error('pipeline not configured');
  const executionArn = `${machine.replace(':stateMachine:', ':execution:')}:${name}`;
  const run = await stepFunctions().send(
    new DescribeExecutionCommand({ executionArn, includedData: 'METADATA_ONLY' }),
  );
  if (!isFailed({ status: (run.status ?? 'RUNNING') as RunStatus })) return false;

  const now = new Date();
  await dynamo().send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { pk: RUN_ACK_PARTITION, sk: name },
      // The first person to acknowledge it stays on record.
      UpdateExpression:
        'SET acked_by = if_not_exists(acked_by, :by), acked_at = if_not_exists(acked_at, :at), expires_at = :exp',
      ExpressionAttributeValues: {
        ':by': email,
        ':at': now.toISOString(),
        ':exp': Math.floor(now.getTime() / 1000) + RUN_ACK_TTL_DAYS * 86400,
      },
    }),
  );
  const url = executionUrl(executionArn);
  const alerts = (await listAlerts()).filter((a) => a.status === 'open' && isAlertOf(a, { url }));
  await Promise.all(alerts.map((a) => acknowledgeAlert(a.sk, email)));
  return true;
}

async function getCallSheet(): Promise<CallSheet | null> {
  try {
    const res = await s3().send(new GetObjectCommand({ Bucket: DOWNSTREAM_BUCKET, Key: CALLSHEET_STATS_KEY }));
    return parseCallSheet((await res.Body?.transformToString()) ?? '{}');
  } catch (err) {
    if (message(err) === 'NoSuchKey') return null; // nothing published yet
    throw err;
  }
}

async function stageNames(arn: string): Promise<string[]> {
  try {
    const res = await stepFunctions().send(new DescribeStateMachineCommand({ stateMachineArn: arn }));
    return stageOrder(res.definition ?? '{}');
  } catch {
    return []; // the stages seen in each run's history are used instead
  }
}

async function history(executionArn: string): Promise<HistoryEvent[]> {
  const events: HistoryEvent[] = [];
  let token: string | undefined;
  for (let page = 0; page < HISTORY_PAGES; page++) {
    const res = await stepFunctions().send(
      new GetExecutionHistoryCommand({
        executionArn,
        maxResults: 1000,
        includeExecutionData: false,
        nextToken: token,
      }),
    );
    for (const e of res.events ?? []) events.push(toEvent(e));
    token = res.nextToken;
    if (!token) break;
  }
  return events;
}

function toEvent(e: SfnEvent): HistoryEvent {
  return {
    id: e.id ?? 0,
    previousEventId: e.previousEventId,
    type: e.type ?? '',
    stateEnteredEventDetails: e.stateEnteredEventDetails,
    stateExitedEventDetails: e.stateExitedEventDetails,
  };
}

export async function listRuns(): Promise<Run[]> {
  const arn = pipelineArn();
  if (!arn) throw new Error('pipeline not configured');
  const [listed, names] = await Promise.all([
    stepFunctions().send(new ListExecutionsCommand({ stateMachineArn: arn, maxResults: RUNS_SHOWN })),
    stageNames(arn),
  ]);
  return Promise.all(
    (listed.executions ?? []).map(async (ex): Promise<Run> => {
      const status = (ex.status ?? 'FAILED') as RunStatus;
      const startedAt = ex.startDate?.toISOString() ?? new Date().toISOString();
      const stoppedAt = ex.stopDate?.toISOString() ?? null;
      let stages: Run['stages'] = [];
      try {
        stages = stagesFromHistory(names, await history(ex.executionArn!), status);
      } catch {
        /* the run is still listed, just without per-stage detail */
      }
      return {
        name: ex.name ?? '',
        status,
        startedAt,
        stoppedAt,
        durationSec: stoppedAt ? (Date.parse(stoppedAt) - Date.parse(startedAt)) / 1000 : null,
        stages,
        url: executionUrl(ex.executionArn ?? ''),
        acknowledged: false, // filled in by getSnapshot
      };
    }),
  );
}

/** Everything the Monitor shows. A failing source is reported, not thrown, so the others still render. */
export async function getSnapshot(): Promise<Snapshot> {
  const [alerts, runs, acks, callSheet] = await Promise.allSettled([
    listAlerts(),
    listRuns(),
    listRunAcks(),
    getCallSheet(),
  ]);
  const now = new Date();
  if (alerts.status === 'rejected') console.error('[admin] alerts failed', message(alerts.reason));
  if (runs.status === 'rejected') console.error('[admin] runs failed', message(runs.reason));
  if (acks.status === 'rejected') console.error('[admin] run acknowledgements failed', message(acks.reason));
  if (callSheet.status === 'rejected') console.error('[admin] call sheet failed', message(callSheet.reason));
  const alertItems = alerts.status === 'fulfilled' ? alerts.value : [];
  return {
    generatedAt: now.toISOString(),
    alerts: alertItems,
    runs:
      runs.status === 'fulfilled'
        ? withAcks(runs.value, acks.status === 'fulfilled' ? acks.value : new Map(), alertItems)
        : [],
    callSheet: callSheet.status === 'fulfilled' ? callSheet.value : null,
    nextRunAt: nextPipelineRun(now).toISOString(),
    errors: {
      ...(alerts.status === 'rejected' && { alerts: 'Could not load alerts.' }),
      ...(runs.status === 'rejected' && { runs: 'Could not load pipeline runs.' }),
      ...(callSheet.status === 'rejected' && { callSheet: 'Could not load the count' }),
    },
  };
}
