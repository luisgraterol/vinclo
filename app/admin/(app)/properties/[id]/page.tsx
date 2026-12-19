import { notFound } from 'next/navigation';
import FridayEditor from '@/components/admin/FridayEditor';
import MonthlyEditor from '@/components/admin/MonthlyEditor';
import PropertyView from '@/components/admin/PropertyView';
import ReportPicker, { type PickerItem } from '@/components/admin/ReportPicker';
import { todayIn, type Owner, type Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import { demoData, demoReports } from '@/lib/admin/demo';
import type { Entry } from '@/lib/admin/entries';
import { fileNo, fileNumber, firstWeekEnd, isWeekEnd, shiftWeek, weekEndOf, weekLabel, type FridayFile } from '@/lib/admin/friday';
import { isMonth, monthLabel, reportMonth, shiftMonth, type MonthlyFile } from '@/lib/admin/monthly';
import { getOnboarding, getOwner, getProperty, listEntries, listFridaysFor, listMonthliesFor, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';
import { dueReports, timelineEvents } from '@/lib/admin/timeline';

export const dynamic = 'force-dynamic';
const SHOWN = 12;

export default async function PropertyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; tab?: string; week?: string; month?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  let today = todayET();
  const demo = await isDemo();
  let property: Property | null | undefined;
  let onboarding: Onboarding | null | undefined;
  let owner: Owner | null | undefined;
  let entries: Entry[] = [];
  let fridays: FridayFile[] = [];
  let monthlies: MonthlyFile[] = [];
  if (demo) {
    const d = demoData(today);
    property = d.properties.find((p) => p.id === id);
    onboarding = d.onboardings.find((o) => o.propertyId === id);
    owner = d.owners.find((o) => o.id === property?.ownerId);
    entries = d.entries.filter((e) => e.propertyId === id);
    const r = demoReports(today);
    fridays = r.fridays.filter((f) => f.propertyId === id);
    monthlies = r.monthlies.filter((f) => f.propertyId === id);
  } else {
    [property, onboarding] = await Promise.all([getProperty(id), getOnboarding(id)]);
    if (property) [owner, entries, fridays, monthlies] = await Promise.all([getOwner(property.ownerId), listEntries(id), listFridaysFor(id), listMonthliesFor(id)]);
  }
  if (!property || !onboarding || !owner) notFound();
  if (!demo) today = todayIn(property.market); // demo dates are built from todayET

  const live = onboarding.milestones.live;
  const due = dueReports({ today, live, fridays, monthlies });
  const events = timelineEvents({ onboarding, fridays, monthlies });
  const tab = q.tab === 'friday' || q.tab === 'monthly' ? q.tab : 'overview';

  let report: React.ReactNode;
  if (tab === 'friday') {
    const thisWeek = weekEndOf(today);
    const weekEnd = q.week && isWeekEnd(q.week) ? q.week : thisWeek;
    const weeks: PickerItem[] = [];
    if (live) for (let w = thisWeek; weeks.length < SHOWN && w >= firstWeekEnd(live); w = shiftWeek(w, -1)) {
      weeks.push({ period: w, title: `File ${fileNo(fileNumber(live, w))}`, sub: weekLabel(w).replace(/ to /, ' – '), status: fridays.find((f) => f.weekEnd === w)?.status ?? 'none' });
    }
    const file = fridays.find((f) => f.weekEnd === weekEnd) ?? null;
    report = (
      <>
        <ReportPicker items={weeks} current={weekEnd} hrefFor={(w) => `/admin/properties/${id}?tab=friday&week=${w}`} />
        {live ? <FridayEditor key={weekEnd} property={property} owner={owner} entries={entries} file={file} weekEnd={weekEnd} live={live} demo={demo} /> : null}
      </>
    );
  } else if (tab === 'monthly') {
    const last = reportMonth(today);
    const month = q.month && isMonth(q.month) ? q.month : last;
    const months: PickerItem[] = [];
    if (live) for (let m = last; months.length < SHOWN && m >= live.slice(0, 7); m = shiftMonth(m, -1)) {
      months.push({ period: m, title: monthLabel(m, 'en'), sub: 'Monthly Owner Report', status: monthlies.find((f) => f.month === m)?.status ?? 'none' });
    }
    const file = monthlies.find((f) => f.month === month) ?? null;
    report = (
      <>
        <ReportPicker items={months} current={month} hrefFor={(m) => `/admin/properties/${id}?tab=monthly&month=${m}`} />
        {live ? <MonthlyEditor key={month} property={property} owner={owner} entries={entries} file={file} month={month} demo={demo} /> : null}
      </>
    );
  }

  return <PropertyView initial={onboarding} property={property} owner={owner} today={today} demo={demo} entries={entries} events={events} due={due} tab={tab} report={report} from={!!q.from} />;
}
