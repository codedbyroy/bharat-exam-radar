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
vi.mock('../services/store.js', () => ({ readStore: vi.fn(async () => ({ jobs: [] })), updateStore: vi.fn(async (fn) => fn({ jobs: [] })) }));
import { readStore, updateStore } from '../services/store.js';
import { enrichPendingJobs, syncAllPortals } from '../services/aggregator.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

it('uploads jobs when enrichment fails', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  vi.mocked(enrichPendingJobs).mockRejectedValueOnce(new Error('provider offline'));
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  try {
    await import('../../scripts/sync-cf.js');
    expect(syncAllPortals).toHaveBeenCalledWith([], { backgroundEnrich: false });
    expect(enrichPendingJobs).toHaveBeenCalledWith({ maxJobs: 30, maxDurationMs: 90000 });
    expect(fetchMock.mock.calls[2][0].pathname).toBe('/api/sync');
    expect(warning).toHaveBeenCalled();
  } finally {
    warning.mockRestore();
  }
});

it('fetches Worker state and seeds jobs before syncing and enriching', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const existing = { id: 'one', enrichedAt: '2026-01-02', stageOneHash: 'same' };
  const local = { id: 'local' };
  const seeded = { jobs: [local] };
  vi.mocked(updateStore).mockImplementationOnce(async fn => { fn(seeded as never); return seeded as never; });
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify([existing]))).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  expect(fetchMock.mock.calls[2][1].signal).toBeInstanceOf(AbortSignal);
  expect(seeded.jobs).toEqual([existing, local]);
  expect(fetchMock.mock.invocationCallOrder[1]).toBeLessThan(vi.mocked(updateStore).mock.invocationCallOrder.at(-1)!);
  expect(vi.mocked(updateStore).mock.invocationCallOrder.at(-1)!).toBeLessThan(vi.mocked(syncAllPortals).mock.invocationCallOrder.at(-1)!);
  expect(vi.mocked(syncAllPortals).mock.invocationCallOrder.at(-1)!).toBeLessThan(vi.mocked(enrichPendingJobs).mock.invocationCallOrder.at(-1)!);
});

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

it.each([
  ['ok', [], []],
  ['ok', [{ title: 'fresh', url: 'https://example.com/fresh' }], [{ title: 'fresh', url: 'https://example.com/fresh' }]],
  ['error', [{ title: 'fresh', url: 'https://example.com/fresh' }], [{ title: 'old', url: 'https://example.com/old' }]],
  [undefined, [{ title: 'fresh', url: 'https://example.com/fresh' }], [{ title: 'old', url: 'https://example.com/old' }]],
])('uses portal status %s to select trending', async (status, fresh, expected) => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  vi.mocked(syncAllPortals).mockResolvedValueOnce({
    portals: status ? [{ id: 'free-job-alert-trending', status }] : [], trending: fresh,
  } as never);
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('[]'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ trending: [{ title: 'old', url: 'https://example.com/old' }] })))
    .mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  expect(JSON.parse(fetchMock.mock.calls[2][1].body).trending).toEqual(expected);
});

it('uploads without replacing trending when metadata is unavailable', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('[]')).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const payload = JSON.parse(fetchMock.mock.calls[2][1].body);
  expect(payload).not.toHaveProperty('trending');
  expect(payload.portalStatuses[0]).toMatchObject({ status: 'error', lastSyncedAt: '', fetchedCount: 0 });
});

 it('fills missing enrichment for unchanged jobs without overwriting fresh fields', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const raw = { id: 'one', stageOneHash: 'same', dateModified: '2026-01-01', summary: '', qualification: [], minAge: 0, maxAge: 0, lastDate: '' };
  const old = { ...raw, enrichedAt: '2026-01-02', summary: 'detail', qualification: ['Graduate'], minAge: 18, maxAge: 30, lastDate: '2099-01-01', officialSiteUrl: 'https://official.example', fees: [{ label: 'fee', value: '10' }] };
  vi.mocked(readStore).mockResolvedValueOnce({ jobs: [raw, { ...raw, id: 'two', stageOneHash: 'changed' }, { ...raw, id: 'three', enrichedAt: 'new', summary: 'new' }, { ...raw, id: 'four', dateModified: '2026-02-01' }] } as never);
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify([old, { ...old, id: 'two' }, { ...old, id: 'three' }, { ...old, id: 'four' }]))).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const jobs = JSON.parse(fetchMock.mock.calls[2][1].body).jobs;
  expect(jobs[0]).toMatchObject(old);
  expect(jobs[0]).toMatchObject({ minAge: 18, maxAge: 30 });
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
  expect(vi.mocked(syncAllPortals).mock.invocationCallOrder.at(-1) ?? 0).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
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
