import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../services/aggregator.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/aggregator.js')>()),
  syncAllPortals: vi.fn(async () => ({ portals: [
    { id: 'failed', status: 'error', lastSyncedAt: '', fetchedCount: 0 },
    { id: 'free-job-alert-trending', status: 'error', lastSyncedAt: '', fetchedCount: 0 },
    { id: 'good', status: 'ok', lastSyncedAt: 'new', fetchedCount: 2 },
  ], trending: [] })),
  enrichPendingJobs: vi.fn(),
}));
vi.mock('../services/store.js', () => ({ readStore: vi.fn(async () => ({ jobs: [] })) }));
import { readStore } from '../services/store.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

it('preserves failed portal metadata and trending from the Worker', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response(JSON.stringify({
    portalStatuses: [{ id: 'failed', lastSyncedAt: 'old', fetchedCount: 9 }, { id: 'good', lastSyncedAt: 'old', fetchedCount: 8 }],
    trending: [{ title: 'old', url: 'https://example.com' }],
  }))).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const payload = JSON.parse(fetchMock.mock.calls[2][1].body);
  expect(payload.portalStatuses[0]).toMatchObject({ status: 'error', lastSyncedAt: 'old', fetchedCount: 9 });
  expect(payload.portalStatuses[2]).toMatchObject({ lastSyncedAt: 'new', fetchedCount: 2 });
  expect(payload.trending).toEqual([{ title: 'old', url: 'https://example.com' }]);
});

it('uploads without replacing trending when metadata is unavailable', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('[]')).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).not.toHaveProperty('trending');
});

 it('fills missing enrichment for unchanged jobs without overwriting fresh fields', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const raw = { id: 'one', stageOneHash: 'same', dateModified: '2026-01-01', summary: '', qualification: [], lastDate: '' };
  const old = { ...raw, enrichedAt: '2026-01-02', summary: 'detail', qualification: ['Graduate'], lastDate: '2099-01-01', officialSiteUrl: 'https://official.example', fees: [{ label: 'fee', value: '10' }] };
  vi.mocked(readStore).mockResolvedValueOnce({ jobs: [raw, { ...raw, id: 'two', stageOneHash: 'changed' }, { ...raw, id: 'three', enrichedAt: 'new', summary: 'new' }, { ...raw, id: 'four', dateModified: '2026-02-01' }] } as never);
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify([old, { ...old, id: 'two' }, { ...old, id: 'three' }, { ...old, id: 'four' }]))).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const jobs = JSON.parse(fetchMock.mock.calls[2][1].body).jobs;
  expect(jobs[0]).toMatchObject(old);
  expect(jobs[1].summary).toBe('');
  expect(jobs[2].summary).toBe('new');
  expect(jobs[2]).toMatchObject({ enrichedAt: 'new', qualification: ['Graduate'], lastDate: '2099-01-01', officialSiteUrl: 'https://official.example', fees: old.fees });
  expect(jobs[3].summary).toBe('');
});

it('does not upload when existing jobs cannot be fetched', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('error', { status: 503 }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(import('../../scripts/sync-cf.js')).rejects.toThrow('Worker jobs fetch failed: 503');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('restores enrichment only when both hashes match, including missing hashes', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const dateModified = '2026-01-01';
  const jobs = [
    { id: 'old-missing', stageOneHash: 'hash', dateModified },
    { id: 'new-missing', dateModified },
    { id: 'both-missing', dateModified },
  ];
  const old = [
    { id: 'old-missing', dateModified },
    { id: 'new-missing', stageOneHash: 'hash', dateModified },
    { id: 'both-missing', dateModified },
  ].map(job => ({ ...job, enrichedAt: 'yes', summary: 'restored' }));
  vi.mocked(readStore).mockResolvedValueOnce({ jobs } as never);
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(old))).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const uploaded = JSON.parse(fetchMock.mock.calls[2][1].body).jobs;
  expect(uploaded[0]).not.toHaveProperty('summary');
  expect(uploaded[1]).not.toHaveProperty('summary');
  expect(uploaded[2].summary).toBe('restored');
});

 it('recalculates restored deadline statuses and preserves special statuses', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const cases = [
    ['expired', '2000-01-01', 'active', 'unverified'],
    ['future', '2099-01-01', 'unverified', 'active'],
    ['result', '2000-01-01', 'result', 'result'],
    ['admit', '2000-01-01', 'admit_card', 'admit_card'],
  ];
  const jobs = cases.map(([id, , status]) => ({ id, status, stageOneHash: 'same', lastDate: '' }));
  const old = cases.map(([id, lastDate]) => ({ id, lastDate, stageOneHash: 'same', enrichedAt: 'yes' }));
  vi.mocked(readStore).mockResolvedValueOnce({ jobs } as never);
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(old))).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const uploaded = JSON.parse(fetchMock.mock.calls[2][1].body).jobs;
  expect(uploaded.map((job: { status: string }) => job.status)).toEqual(cases.map(([, , , expected]) => expected));
});
