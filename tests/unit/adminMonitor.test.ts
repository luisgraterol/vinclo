import { describe, expect, it } from 'vitest';
import { pipelineArn } from '@/lib/admin/aws';
import { parseCallSheet } from '@/lib/admin/callsheet';
import { ackAlertIn, ackRunIn, failureSummary, stageOrder, stagesFromHistory, withAcks, type HistoryEvent } from '@/lib/admin/runs';
import { averageDuration, filterAlerts, health, leadStats } from '@/lib/admin/summary';
import { formatClock, formatDay, formatDuration, formatSpan, formatTime, nextWeeklyRun } from '@/lib/admin/time';
import type { AlertItem, Run, Snapshot } from '@/lib/admin/types';

const DEFINITION = JSON.stringify({
  StartAt: 'Extract',
  States: {
    Extract: { Type: 'Parallel', Next: 'Normalize' },
    Normalize: { Type: 'Parallel', Next: 'Enrich-Phones' },
    'Enrich-Phones': { Type: 'Parallel', End: true },
  },
});

let id = 0;
const ev = (type: string, extra: Partial<HistoryEvent> = {}): HistoryEvent => ({ id: ++id, type, ...extra });
const entered = (type: string, name: string) => ev(type, { stateEnteredEventDetails: { name } });
const exited = (type: string, name: string) => ev(type, { stateExitedEventDetails: { name } });

describe('stageOrder', () => {
  it('follows StartAt and Next', () => {
    expect(stageOrder(DEFINITION)).toEqual(['Extract', 'Normalize', 'Enrich-Phones']);
  });
});

describe('stagesFromHistory', () => {
  const names = ['Extract', 'Normalize', 'Enrich-Phones'];

  it('marks the open stage as failed and the rest as skipped when the run failed', () => {
    id = 0;
    const events = [
      entered('ParallelStateEntered', 'Extract'),
      entered('PassStateEntered', 'dbpr-failed-continue'),
      exited('ParallelStateExited', 'Extract'),
      entered('ParallelStateEntered', 'Normalize'),
      entered('TaskStateEntered', 'normalize-leads'),
    ];
    // Real histories chain each event to the one that caused it.
    events.push({ id: ++id, type: 'TaskSubmitted', previousEventId: events[events.length - 1].id });
    events.push({ id: ++id, type: 'TaskFailed', previousEventId: events[events.length - 1].id });
    const stages = stagesFromHistory(names, events, 'FAILED');
    expect(stages.map((s) => s.status)).toEqual(['succeeded', 'failed', 'skipped']);
    expect(stages[0].warnSteps).toEqual(['dbpr']);
    expect(stages[0].failedSteps).toEqual([]);
    expect(stages[1].failedSteps).toEqual(['normalize-leads']);
  });

  it('shows the open stage as running and the rest as pending while the run goes', () => {
    id = 0;
    const stages = stagesFromHistory(names, [entered('ParallelStateEntered', 'Extract')], 'RUNNING');
    expect(stages.map((s) => s.status)).toEqual(['running', 'pending', 'pending']);
  });

  it('works without a definition, from the stages seen in the history', () => {
    id = 0;
    const events = [entered('ParallelStateEntered', 'A'), exited('ParallelStateExited', 'A')];
    expect(stagesFromHistory([], events, 'SUCCEEDED').map((s) => [s.name, s.status])).toEqual([['A', 'succeeded']]);
  });
});

const run = (over: Partial<Run>): Run => ({
  name: 'r',
  status: 'SUCCEEDED',
  startedAt: '2026-12-08T11:00:00Z',
  stoppedAt: '2026-12-08T12:00:00Z',
  durationSec: 3600,
  stages: [],
  url: 'u',
  acknowledged: false,
  ...over,
});

describe('failureSummary', () => {
  it('names the failed stage', () => {
    const r = run({ status: 'FAILED', stages: [{ name: 'Enrich-Phones', status: 'failed', failedSteps: [], warnSteps: [] }] });
    expect(failureSummary(r)).toBe('Failed at Enrich-Phones');
    expect(failureSummary(run({}))).toBeNull();
  });
});

const alert = (over: Partial<AlertItem>): AlertItem => ({
  sk: 'k',
  id: 'i',
  ts: '2026-12-15T12:00:00Z',
  kind: 'pipeline',
  severity: 'critical',
  title: 't',
  detail: '',
  links: [],
  status: 'open',
  ...over,
});

describe('acknowledging a failed run', () => {
  const failed = run({ name: 'f', status: 'FAILED', url: 'exec-f' });
  const link = (url: string) => [{ label: 'Step Functions', url }];
  const snap: Snapshot = {
    generatedAt: '2026-12-17T12:00:00Z',
    nextRunAt: '2026-12-21T11:00:00Z',
    alerts: [
      alert({ sk: 'mine', links: link('exec-f') }),
      alert({ sk: 'other', links: link('exec-g') }),
      alert({ sk: 'task', kind: 'ecs_task' }),
    ],
    runs: [failed, run({ name: 'g', status: 'FAILED', url: 'exec-g' }), run({ name: 'ok' })],
    callSheet: null,
    errors: {},
  };
  const acked = (s: Snapshot) => ({
    runs: s.runs.filter((r) => r.acknowledged).map((r) => r.name),
    alerts: s.alerts.filter((a) => a.status === 'acknowledged').map((a) => a.sk),
  });

  it('works from the run or from its alert, and touches nothing else', () => {
    expect(acked(ackRunIn(snap, 'f'))).toEqual({ runs: ['f'], alerts: ['mine'] });
    expect(acked(ackAlertIn(snap, 'mine'))).toEqual({ runs: ['f'], alerts: ['mine'] });
    expect(acked(ackAlertIn(snap, 'task'))).toEqual({ runs: [], alerts: ['task'] });
  });

  it('keeps earlier acknowledgements when another one is made', () => {
    expect(acked(ackAlertIn(ackRunIn(snap, 'f'), 'other')).runs).toEqual(['f', 'g']);
  });

  it('reads stored acknowledgements, for failed runs only', () => {
    const runs = withAcks(snap.runs, new Map([['f', 'ana@x.com'], ['ok', 'ana@x.com']]), []);
    expect(runs.map((r) => [r.acknowledged, r.ackedBy])).toEqual([[true, 'ana@x.com'], [false, undefined], [false, undefined]]);
  });
});

describe('parseCallSheet', () => {
  const pub = (day: string, owners: number, units: number) => ({ published_at: `2026-12-${day}T12:00:00Z`, owners, units });

  it('gives the newest counts and the change since the one before', () => {
    expect(parseCallSheet(JSON.stringify({ history: [pub('07', 500, 600), pub('14', 512, 640)] }))).toEqual({
      publishedAt: '2026-12-14T12:00:00Z',
      leads: 512,
      units: 640,
      change: 12,
    });
    expect(parseCallSheet(JSON.stringify({ history: [pub('14', 5, 6)] }))?.change).toBeNull();
    expect(parseCallSheet('{}')).toBeNull();
  });
});

describe('summary', () => {
  const now = new Date('2026-12-17T12:00:00Z');

  it('counts only open non-lead alerts in the health banner', () => {
    const alerts = [
      alert({}),
      alert({ sk: 'b', severity: 'warning', kind: 'earnings_gap' }),
      alert({ sk: 'c', status: 'acknowledged' }),
      alert({ sk: 'd', kind: 'lead', severity: 'info' }),
    ];
    expect(health(alerts)).toEqual({ level: 'critical', critical: 1, other: 1 });
    expect(health([alert({ kind: 'lead', severity: 'info' })]).level).toBe('ok');
  });

  it('counts leads of the last 7 days', () => {
    const alerts = [
      alert({ kind: 'lead', ts: '2026-12-16T12:00:00Z' }),
      alert({ sk: 'b', kind: 'lead', ts: '2026-12-16T12:00:00Z', status: 'acknowledged' }),
      alert({ sk: 'c', kind: 'lead', ts: '2026-12-01T12:00:00Z' }),
    ];
    expect(leadStats(alerts, now)).toEqual({ last7d: 2, unreviewed: 1 });
    expect(filterAlerts(alerts, 'lead')).toHaveLength(3);
    expect(filterAlerts(alerts, 'open')).toHaveLength(2);
  });

  it('averages successful runs of the last 28 days only', () => {
    const runs = [
      run({ durationSec: 3600, startedAt: '2026-12-08T11:00:00Z' }),
      run({ durationSec: 7200, startedAt: '2026-12-01T11:00:00Z' }),
      run({ status: 'FAILED', durationSec: 10 }),
      run({ durationSec: 99999, startedAt: '2026-10-01T11:00:00Z' }),
    ];
    expect(averageDuration(runs, now)).toBe(5400);
    expect(averageDuration([], now)).toBeNull();
  });
});

describe('time', () => {
  it('formats in Venezuela time, the same offset all year', () => {
    expect(formatTime('2026-12-15T12:42:00Z')).toBe('Tue Dec 15, 8:42 VET');
    expect(formatTime('2026-07-15T12:42:00Z')).toBe('Wed Jul 15, 8:42 VET');
    expect(formatDay('2026-12-16T03:00:00Z')).toBe('Tue Dec 15'); // 23:00 the day before
    // The schedule stays at 5:00 Central: 7:00 in Venezuela in winter, 6:00 in summer
    expect(formatClock(nextWeeklyRun(new Date('2026-12-17T12:00:00Z')).toISOString())).toBe('7:00 VET');
    expect(formatClock(nextWeeklyRun(new Date('2026-07-01T12:00:00Z')).toISOString())).toBe('6:00 VET');
  });

  it('formats durations and spans', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(6120)).toBe('1h 42m');
    expect(formatSpan(4 * 86400 + 11 * 3600)).toBe('4d 11h');
    expect(formatSpan(1200)).toBe('20m');
  });

  it('finds the next Monday 5:00 Central, across DST', () => {
    // Wed Dec 17 2026 -> Mon Dec 21 05:00 CST (UTC-6) = 11:00Z
    expect(nextWeeklyRun(new Date('2026-12-17T12:00:00Z')).toISOString()).toBe('2026-12-21T11:00:00.000Z');
    // Monday before 5:00 -> same day; after 5:00 -> next week
    expect(nextWeeklyRun(new Date('2026-12-21T10:00:00Z')).toISOString()).toBe('2026-12-21T11:00:00.000Z');
    expect(nextWeeklyRun(new Date('2026-12-21T12:00:00Z')).toISOString()).toBe('2026-12-28T11:00:00.000Z');
    // Summer: CDT is UTC-5
    expect(nextWeeklyRun(new Date('2026-07-01T12:00:00Z')).toISOString()).toBe('2026-07-06T10:00:00.000Z');
  });
});

describe('pipelineArn', () => {
  it('uses the override, else builds it from the role account', () => {
    expect(pipelineArn({ PIPELINE_STATE_MACHINE_ARN: 'x' })).toBe('x');
    expect(pipelineArn({ AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/r' })).toBe(
      'arn:aws:states:us-east-1:123456789012:stateMachine:vinclo-weekly',
    );
    expect(pipelineArn({})).toBeNull();
  });
});
