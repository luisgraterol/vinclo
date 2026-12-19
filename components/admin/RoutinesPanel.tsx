'use client';

import { useState } from 'react';
import { shortDate } from '@/lib/admin/format';
import type { Property } from '@/lib/admin/model';
import { reportHref } from '@/lib/admin/timeline';
import { groupRoutines, type RoutineGroup, type RoutineItem } from '@/lib/admin/routines';
import styles from './Ops.module.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Which period a group covers: "Week of Dec 7" for weekly routines, the month for monthly and quarterly ones. */
export const periodLabel = (period: string) => (period.length === 10 ? `Week of ${shortDate(period)}` : `${MONTHS[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`);
const dueLabel = (g: RoutineGroup) => (g.state === 'overdue' ? `Overdue since ${shortDate(g.due)}` : g.state === 'today' ? 'Due today' : `Due ${shortDate(g.due)}`);
const TONE = { overdue: 'crit', today: 'warn', soon: 'mute' } as const;

function Group({ g, address, onToggle }: { g: RoutineGroup; address: Map<string, string>; onToggle: (items: RoutineItem[], done: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const status = g.complete ? <span className={styles.when}>Done</span> : <span className={`${styles.pill} ${styles[TONE[g.state]]}`}>{dueLabel(g)}</span>;
  const title = (
    <>
      <span className={styles.rgtitle}><b>{g.title}</b><span className={styles.sub}>{periodLabel(g.period)}</span></span>
      {g.portfolio ? null : <span className={styles.rgprog}>{g.doneCount} of {g.total} {g.total === 1 ? 'property' : 'properties'}</span>}
    </>
  );
  if (g.portfolio) {
    return (
      <div className={`${styles.rg} ${g.complete ? styles.rdone : ''}`}>
        <div className={styles.rgrow}>
          <span className={styles.rgmain}>{title}<span className={styles.rhintInline}>{g.hint}</span></span>
          {status}
          <button type="button" className={styles.btn} onClick={() => onToggle(g.rows, !g.complete)}>{g.complete ? 'Undo' : 'Done'}</button>
        </div>
      </div>
    );
  }
  return (
    <div className={`${styles.rg} ${g.complete ? styles.rdone : ''}`}>
      <div className={styles.rgrow}>
        <button type="button" className={styles.rgmain} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className={`${styles.chev} ${open ? styles.chevOpen : ''}`} aria-hidden="true" />
          <span className={styles.rgtext}>{title}</span>
        </button>
        {status}
        <button type="button" className={styles.btn} onClick={() => onToggle(g.rows, !g.complete)}>{g.complete ? 'Undo all' : 'Mark all done'}</button>
      </div>
      {open ? (
        <div className={styles.rgbody}>
          <p className={styles.rhint}>{g.hint}</p>
          <ul className={styles.list}>
            {g.rows.map((i) => (
              <li key={i.id} className={i.done ? styles.rdone : undefined}>
                <span className={styles.grow}>{i.propertyId ? address.get(i.propertyId) : 'All properties'}</span>
                {reportHref(i) ? <a className={styles.btn} href={reportHref(i)}>Open</a> : null}
                <button type="button" className={styles.btn} onClick={() => onToggle([i], !i.done)}>{i.done ? 'Undo' : 'Done'}</button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The playbook's weekly, monthly and quarterly routines, one row per routine and period.
 * `today` shows only what is overdue or due today and links to the full list; `all` shows everything.
 */
export default function RoutinesPanel({ items, properties, mode, filtered, href, onToggle }: { items: RoutineItem[]; properties: Property[]; mode: 'today' | 'all'; filtered: boolean; href: string; onToggle: (items: RoutineItem[], done: boolean) => void }) {
  const address = new Map(properties.map((p) => [p.id, `${p.address}${p.unit ? `, ${p.unit}` : ''}`]));
  const all = groupRoutines(items);
  const groups = mode === 'today' ? all.filter((g) => !g.complete && g.state !== 'soon') : all;
  const openGroups = all.filter((g) => !g.complete);
  const overdue = openGroups.filter((g) => g.state === 'overdue').length;
  const today = openGroups.filter((g) => g.state === 'today').length;
  const summary = openGroups.length === 0 ? 'All done' : [overdue ? `${overdue} overdue` : '', today ? `${today} due today` : '', `${openGroups.length} open`].filter(Boolean).join(' · ');

  return (
    <div className={styles.panel}>
      <header>Routines <span className={styles.muted} style={{ fontWeight: 400 }}>{summary}</span></header>
      {groups.length === 0 ? (
        <div className={styles.empty}><span>{mode === 'today' ? 'No routines overdue or due today.' : 'No routines right now.'}</span></div>
      ) : groups.map((g) => <Group key={g.id} g={g} address={address} onToggle={onToggle} />)}
      {mode === 'today' ? (
        <div className={styles.pad}><a className={styles.rowlink} href={href}>See all routines{all.length > groups.length ? ` (${all.length - groups.length} more)` : ''}</a></div>
      ) : null}
      {filtered ? <div className={styles.pad}><span className={styles.sub}>Routines that cover every property are hidden while a filter is on.</span></div> : null}
    </div>
  );
}
