import { enrichPendingJobs, syncAllPortals } from '../server/services/aggregator.js';
import { readStore } from '../server/services/store.js';

const endpoint = process.env.WORKER_URL;
const secret = process.env.SYNC_SECRET;
if (!endpoint || !secret) throw new Error('WORKER_URL and SYNC_SECRET are required');
const result = await syncAllPortals();
await enrichPendingJobs();
const store = await readStore();
const response = await fetch(new URL('/api/sync', endpoint), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
  body: JSON.stringify({ jobs: store.jobs.filter(job => !job.isSample), portalStatuses: result.portals, trending: result.trending }),
});
if (!response.ok) throw new Error(`Worker sync failed: ${response.status} ${await response.text()}`);
console.log('Worker sync complete:', await response.text());
