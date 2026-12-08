import { annualCalendar } from '../data/annualCalendar.js';
import type { JobPosting, UpcomingItem, UpcomingResponse, UpcomingView } from '../types.js';

export const indiaToday = (now = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

export const isExpectedMonth = (value?: string): value is string => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value ?? '');
export const invalidUpcomingView = { error: 'view must be next3months or annual' };

// Parse the raw query in both runtimes so duplicate and bracketed view parameters agree.
export function upcomingView(params: URLSearchParams): UpcomingView | undefined {
  const values = params.getAll('view');
  if ([...params.keys()].some(key => key.startsWith('view['))) return undefined;
  if (!values.length) return 'next3months';
  if (values.length === 1 && (values[0] === 'next3months' || values[0] === 'annual')) return values[0];
}

export function isoDay(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(value))) return undefined;
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(day)) return day;
}

// Views span the current India calendar month plus two or eleven more months.
// Exact start dates take precedence. A published job with only an opening month is
// eligible for that month, while stale openings, closed jobs and samples are excluded.
export function buildUpcoming(jobs: readonly JobPosting[], view: UpcomingView, now = new Date()): UpcomingResponse {
  const today = indiaToday(now);
  const [year, month] = today.split('-').map(Number);
  const window = Array.from({ length: view === 'annual' ? 12 : 3 }, (_, offset) =>
    new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7));
  const items: UpcomingItem[] = [];
  for (const job of jobs) {
    if (job.status !== 'upcoming' || job.isSample) continue;
    const start = isoDay(job.startDate);
    const last = isoDay(job.lastDate);
    if ((start && start <= today) || (last && last < today)) continue;
    const expectedMonth = start?.slice(0, 7) ?? job.expectedMonth;
    if (!isExpectedMonth(expectedMonth) || !window.includes(expectedMonth)) continue;
    const roadmapSlug = annualCalendar.find(entry => entry.category === job.category && entry.matches(job))?.roadmapSlug;
    items.push({ ...job, status: 'upcoming', kind: 'job', expectedMonth, ...(roadmapSlug && { roadmapSlug }) });
  }
  for (const { month: recurringMonth, matches: _matches, ...entry } of annualCalendar) {
    const expectedMonth = window.find(value => Number(value.slice(5)) === recurringMonth);
    if (expectedMonth) items.push({ ...entry, expectedMonth, kind: 'calendar' });
  }
  items.sort((a, b) => a.expectedMonth.localeCompare(b.expectedMonth) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  return { view, items };
}
