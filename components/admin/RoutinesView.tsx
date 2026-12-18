'use client';

import { useMemo } from 'react';
import { hasFilter, propertyMatches, type TodayFilter } from '@/lib/admin/filter';
import type { Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import { liveDates, routinesFor } from '@/lib/admin/routines';
import RoutinesPanel from './RoutinesPanel';
import { useRoutineDone } from './useRoutineDone';
import styles from './Ops.module.css';

/** Every routine for the period, not only what is overdue: the full list behind the Today panel. */
export default function RoutinesView({ properties, onboardings, today, demo, routineDone, filter }: { properties: Property[]; onboardings: Onboarding[]; today: string; demo: boolean; routineDone: string[]; filter: TodayFilter }) {
  const { done, error, toggle } = useRoutineDone(routineDone, demo);
  const items = useMemo(() => {
    const ids = new Set(properties.filter((p) => propertyMatches(p, filter)).map((p) => p.id));
    const live = liveDates(onboardings.filter((o) => ids.has(o.propertyId)));
    return routinesFor({ today, live, done }).filter((i) => !hasFilter(filter) || i.propertyId);
  }, [properties, onboardings, today, done, filter]);

  return (
    <>
      <div className={styles.top}>
        <h1>Routines <span className={styles.muted} style={{ fontWeight: 400 }}>the playbook&apos;s weekly and monthly checklist</span></h1>
        <a className={styles.btn} href="/admin/today">Back to Today</a>
      </div>
      <div className={styles.body}>
        {error ? <div className={styles.err} role="alert">{error}</div> : null}
        <RoutinesPanel mode="all" items={items} properties={properties} filtered={hasFilter(filter)} href="/admin/routines" onToggle={toggle} />
      </div>
    </>
  );
}
