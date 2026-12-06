import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../services/aggregator.js', () => ({
  syncAllPortals: vi.fn(async () => ({ portals: [
    { id: 'failed', status: 'error', lastSyncedAt: '', fetchedCount: 0 },
    { id: 'free-job-alert-trending', status: 'error', lastSyncedAt: '', fetchedCount: 0 },
    { id: 'good', status: 'ok', lastSyncedAt: 'new', fetchedCount: 2 },
  ], trending: [] })),
  enrichPendingJobs: vi.fn(),
}));
vi.mock('../services/store.js', () => ({ readStore: vi.fn(async () => ({ jobs: [] })) }));

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

it('preserves failed portal metadata and trending from the Worker', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
    portalStatuses: [{ id: 'failed', lastSyncedAt: 'old', fetchedCount: 9 }, { id: 'good', lastSyncedAt: 'old', fetchedCount: 8 }],
    trending: [{ title: 'old', url: 'https://example.com' }],
  }))).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  const payload = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(payload.portalStatuses[0]).toMatchObject({ status: 'error', lastSyncedAt: 'old', fetchedCount: 9 });
  expect(payload.portalStatuses[2]).toMatchObject({ lastSyncedAt: 'new', fetchedCount: 2 });
  expect(payload.trending).toEqual([{ title: 'old', url: 'https://example.com' }]);
});

it('uploads without replacing trending when metadata is unavailable', async () => {
  vi.stubEnv('WORKER_URL', 'https://worker.example');
  vi.stubEnv('SYNC_SECRET', 'secret');
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  await import('../../scripts/sync-cf.js');
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty('trending');
});
