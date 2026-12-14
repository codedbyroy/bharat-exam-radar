import { enrichPendingJobs, syncAllPortals, updateStatus } from '../server/services/aggregator.js';
import { readStore, updateStore } from '../server/services/store.js';
import type { JobPosting, PortalStatus, TrendingItem } from '../server/types.js';

const endpoint = process.env.WORKER_URL;
const secret = process.env.SYNC_SECRET;
if (!endpoint || !secret) throw new Error('WORKER_URL and SYNC_SECRET are required');
const jobsResponse = await fetch(new URL('/api/jobs', endpoint), { signal: AbortSignal.timeout(10000), cache: 'no-store' });
if (!jobsResponse.ok) throw new Error(`Worker jobs fetch failed: ${jobsResponse.status}`);
const existing: unknown = await jobsResponse.json();
if (!Array.isArray(existing)) throw new Error('Worker jobs response is invalid');
const existingById = new Map((existing as JobPosting[]).map(job => [job.id, job]));
let previous: { portalStatuses?: PortalStatus[]; trending?: TrendingItem[] } = {};
try {
  const meta = await fetch(new URL('/api/meta', endpoint), { signal: AbortSignal.timeout(10000) });
  if (!meta.ok) throw new Error(`HTTP ${meta.status}`);
  const metadata: unknown = await meta.json();
  if (metadata && typeof metadata === 'object') previous = metadata as typeof previous;
} catch (error) {
  console.warn('Could not fetch Worker metadata:', error);
}
await updateStore(store => {
  store.jobs = [...existing as JobPosting[], ...store.jobs.filter(job => !existingById.has(job.id))];
});
const result = await syncAllPortals([], { backgroundEnrich: false });
try {
  await enrichPendingJobs({ maxJobs: 30, maxDurationMs: 90000 });
} catch (error) {
  console.warn('Background enrichment failed:', error);
}
const store = await readStore();
const jobs = store.jobs.filter(job => !job.isSample).map(job => {
  const old = existingById.get(job.id);
  if (old && !job.enrichedAt && !job.enrichAttemptedAt && old.enrichAttemptedAt &&
      (old.dateModified ?? '') === (job.dateModified ?? '') &&
      (old.stageOneHash ?? '') === (job.stageOneHash ?? '')) job = { ...job, enrichAttemptedAt: old.enrichAttemptedAt };
  if (!old?.enrichedAt ||
      (old.dateModified ?? '') !== (job.dateModified ?? '') ||
      (old.stageOneHash ?? '') !== (job.stageOneHash ?? '')) return job;
  const merged = { ...job };
  const keys = ['enrichedAt', 'summary', 'qualification', 'minAge', 'maxAge', 'startDate', 'lastDate', 'examDate', 'feeGeneral', 'feeReserved', 'importantDates', 'vacancyBreakdown', 'fees', 'selectionProcess', 'applyUrl', 'notificationUrl', 'officialSiteUrl', 'salary', 'advtNo', 'applyMode'] as const;
  for (const key of keys) {
    const value = merged[key];
    if ((value == null || value === '' || (Array.isArray(value) && !value.length) || ((key === 'minAge' || key === 'maxAge') && value === 0 && (old[key] ?? 0) > 0)) && old[key] !== undefined) Object.assign(merged, { [key]: old[key] });
  }
  updateStatus(merged);
  return merged;
});
const oldStatuses = Array.isArray(previous.portalStatuses) ? previous.portalStatuses : [];
const portalStatuses = result.portals.map(status => {
  const old = oldStatuses.find(item => item?.id === status.id);
  if (status.status === 'ok' || !old) return status;
  return { ...status, lastSyncedAt: old.lastSyncedAt || status.lastSyncedAt, fetchedCount: status.fetchedCount || old.fetchedCount || 0 };
});
const trendingFailed = result.portals.find(status => status.id === 'free-job-alert-trending')?.status !== 'ok';
const trending = trendingFailed
  ? (Array.isArray(previous.trending) ? previous.trending : undefined)
  : result.trending;
const CHUNK_SIZE = 500;
if (jobs.length === 0) {
  const response = await fetch(new URL('/api/sync', endpoint), {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jobs: [], portalStatuses, trending }),
  });
  if (!response.ok) throw new Error(`Worker sync failed: ${response.status} ${await response.text()}`);
  console.log('Worker sync complete:', await response.text());
} else {
  for (let i = 0; i < jobs.length; i += CHUNK_SIZE) {
    const chunk = jobs.slice(i, i + CHUNK_SIZE);
    const isLast = i + CHUNK_SIZE >= jobs.length;
    const response = await fetch(new URL('/api/sync', endpoint), {
      method: 'POST',
      signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        jobs: chunk,
        portalStatuses: isLast ? portalStatuses : [],
        trending: isLast ? trending : undefined,
      }),
    });
    if (!response.ok) throw new Error(`Worker sync failed at chunk ${i}: ${response.status} ${await response.text()}`);
  }
  console.log('Worker sync complete:', jobs.length, 'jobs synchronized successfully in chunks.');
}
