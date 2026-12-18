import type { AlertItem, Run, RunStage, RunStatus, Snapshot, StageStatus } from './types';

// Pure helpers that turn Step Functions data into what the Monitor shows.

export interface HistoryEvent {
  id: number;
  previousEventId?: number;
  type: string;
  stateEnteredEventDetails?: { name?: string };
  stateExitedEventDetails?: { name?: string };
}

/** Ordered stage names from the state machine definition (follows StartAt and Next). */
export function stageOrder(definition: string): string[] {
  const def = JSON.parse(definition) as {
    StartAt: string;
    States: Record<string, { Next?: string }>;
  };
  const order: string[] = [];
  let cur: string | undefined = def.StartAt;
  while (cur && def.States[cur] && !order.includes(cur)) {
    order.push(cur);
    cur = def.States[cur].Next;
  }
  return order;
}

const FAILED_CONTINUE = /-failed-continue$/;

/** Name of the Task state a failure belongs to, found by walking back the event chain. */
function failedStep(byId: Map<number, HistoryEvent>, event: HistoryEvent): string | null {
  let cur: HistoryEvent | undefined = event;
  for (let i = 0; cur && i < 50; i++) {
    if (cur.type === 'TaskStateEntered') return cur.stateEnteredEventDetails?.name ?? null;
    cur = cur.previousEventId ? byId.get(cur.previousEventId) : undefined;
  }
  return null;
}

/**
 * Status of each stage in a run. A stage that was entered but not exited is running while the
 * run is, and failed once the run ended badly; stages never entered are pending or skipped.
 * Stages run one after another, so a failure belongs to the stage that is open when it happens.
 */
export function stagesFromHistory(
  stageNames: string[],
  events: HistoryEvent[],
  runStatus: RunStatus,
): RunStage[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const entered = new Set<string>();
  const exited = new Set<string>();
  const failed: Record<string, string[]> = {};
  const warn: Record<string, string[]> = {};
  const allNames = [...stageNames];
  let current: string | null = null;

  for (const e of events) {
    const entering = e.stateEnteredEventDetails?.name;
    const leaving = e.stateExitedEventDetails?.name;
    if (e.type === 'ParallelStateEntered' && entering) {
      entered.add(entering);
      current = entering;
      if (!allNames.includes(entering)) allNames.push(entering);
    } else if (e.type === 'ParallelStateExited' && leaving) {
      exited.add(leaving);
      current = null;
    } else if (current && e.type === 'PassStateEntered' && entering && FAILED_CONTINUE.test(entering)) {
      (warn[current] ??= []).push(entering.replace(FAILED_CONTINUE, ''));
    } else if (current && (e.type === 'TaskFailed' || e.type === 'TaskTimedOut')) {
      const step = failedStep(byId, e);
      if (step && !failed[current]?.includes(step)) (failed[current] ??= []).push(step);
    }
  }

  const finished = runStatus !== 'RUNNING';
  return allNames.map((name): RunStage => {
    let status: StageStatus;
    if (exited.has(name)) status = 'succeeded';
    else if (entered.has(name)) status = finished ? 'failed' : 'running';
    else status = finished ? 'skipped' : 'pending';
    // A stage that finished fine only had optional (allow_failure) steps fail: those are warnings.
    const failedSteps = status === 'succeeded' ? [] : (failed[name] ?? []);
    return { name, status, failedSteps, warnSteps: warn[name] ?? [] };
  });
}

export function isFailed(run: { status: RunStatus }): boolean {
  return run.status !== 'SUCCEEDED' && run.status !== 'RUNNING';
}

/** A failed run also raises a pipeline alert, which links to the same execution. */
export function isAlertOf(alert: AlertItem, run: { url: string }): boolean {
  return alert.kind === 'pipeline' && alert.links.some((l) => l.url === run.url);
}

/** Marks the failed runs acknowledged by themselves (`acks`: run name -> who) or through their alert. */
export function withAcks(runs: Run[], acks: Map<string, string | undefined>, alerts: AlertItem[]): Run[] {
  return runs.map((run) => {
    if (!isFailed(run)) return run;
    if (acks.has(run.name)) return { ...run, acknowledged: true, ackedBy: acks.get(run.name) };
    const alert = alerts.find((a) => a.status === 'acknowledged' && isAlertOf(a, run));
    return alert ? { ...run, acknowledged: true, ackedBy: alert.ackedBy } : run;
  });
}

/** The snapshot once an alert is acknowledged: the run it is about is too. */
export function ackAlertIn(snap: Snapshot, sk: string): Snapshot {
  const alerts = snap.alerts.map((a) => (a.sk === sk ? { ...a, status: 'acknowledged' as const } : a));
  return { ...snap, alerts, runs: withAcks(snap.runs, new Map(), alerts) };
}

/** The snapshot once a run is acknowledged: its pipeline alert is too. */
export function ackRunIn(snap: Snapshot, name: string): Snapshot {
  const run = snap.runs.find((r) => r.name === name);
  if (!run) return snap;
  return {
    ...snap,
    runs: snap.runs.map((r) => (r === run ? { ...r, acknowledged: true } : r)),
    alerts: snap.alerts.map((a) => (isAlertOf(a, run) ? { ...a, status: 'acknowledged' as const } : a)),
  };
}

export function runLabel(run: Run): string {
  if (run.status === 'SUCCEEDED') return 'Succeeded';
  if (run.status === 'RUNNING') return 'Running';
  if (run.status === 'TIMED_OUT') return 'Timed out';
  if (run.status === 'ABORTED') return 'Aborted';
  return 'Failed';
}

/** One-line reason shown next to a failed run, e.g. "Failed at Enrich-Phones". */
export function failureSummary(run: Run): string | null {
  if (!isFailed(run)) return null;
  const stage = run.stages.find((s) => s.status === 'failed');
  return stage ? `${runLabel(run)} at ${stage.name}` : runLabel(run);
}
