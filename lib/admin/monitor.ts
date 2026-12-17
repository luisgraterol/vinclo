import { QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  DescribeStateMachineCommand,
  GetExecutionHistoryCommand,
  ListExecutionsCommand,
  type HistoryEvent as SfnEvent,
} from '@aws-sdk/client-sfn';
import { REGION, TABLE_NAME, dynamo, pipelineArn, stepFunctions } from './aws';
import { stageOrder, stagesFromHistory, type HistoryEvent } from './runs';
import { nextWeeklyRun } from './time';
import type { AlertItem, Run, RunStatus, Snapshot } from './types';

const PARTITION = 'ALERT';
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
        url:
          `https://${REGION}.console.aws.amazon.com/states/home?region=${REGION}` +
          `#/v2/executions/details/${ex.executionArn}`,
      };
    }),
  );
}

/** Everything the Monitor shows. A failing source is reported, not thrown, so the other still renders. */
export async function getSnapshot(): Promise<Snapshot> {
  const [alerts, runs] = await Promise.allSettled([listAlerts(), listRuns()]);
  const now = new Date();
  if (alerts.status === 'rejected') console.error('[admin] alerts failed', message(alerts.reason));
  if (runs.status === 'rejected') console.error('[admin] runs failed', message(runs.reason));
  return {
    generatedAt: now.toISOString(),
    alerts: alerts.status === 'fulfilled' ? alerts.value : [],
    runs: runs.status === 'fulfilled' ? runs.value : [],
    nextRunAt: nextWeeklyRun(now).toISOString(),
    errors: {
      ...(alerts.status === 'rejected' && { alerts: 'Could not load alerts.' }),
      ...(runs.status === 'rejected' && { runs: 'Could not load pipeline runs.' }),
    },
  };
}
