export type Severity = 'critical' | 'warning' | 'info';
export type AlertKind = 'ecs_task' | 'pipeline' | 'earnings_gap' | 'lead' | 'other';

export interface AlertLink {
  label: string;
  url: string;
}

export interface AlertItem {
  sk: string;
  id: string;
  ts: string; // ISO UTC
  kind: AlertKind;
  severity: Severity;
  title: string;
  detail: string;
  links: AlertLink[];
  status: 'open' | 'acknowledged';
  ackedBy?: string;
  ackedAt?: string;
}

export type RunStatus = 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'TIMED_OUT' | 'ABORTED';
export type StageStatus = 'succeeded' | 'failed' | 'running' | 'pending' | 'skipped';

export interface RunStage {
  name: string;
  status: StageStatus;
  /** Steps that failed and stopped the pipeline. */
  failedSteps: string[];
  /** Optional steps (allow_failure) that failed while the pipeline went on. */
  warnSteps: string[];
}

export interface Run {
  name: string;
  status: RunStatus;
  startedAt: string;
  stoppedAt: string | null;
  durationSec: number | null;
  stages: RunStage[];
  url: string;
  acknowledged: boolean;
  ackedBy?: string;
}

/** What crm-sync last published to the Google Sheet. A lead is an owner with a verified phone. */
export interface CallSheet {
  publishedAt: string;
  leads: number;
  units: number;
  /** Leads compared with the previous publication; null when there is none. */
  change: number | null;
}

export interface Snapshot {
  generatedAt: string;
  alerts: AlertItem[];
  runs: Run[];
  callSheet: CallSheet | null;
  nextRunAt: string;
  errors: { alerts?: string; runs?: string; callSheet?: string };
}
