import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../client/src/api.js';

afterEach(() => vi.unstubAllGlobals());
it('preserves source and unknown eligibility in listings', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ id: '1', level: 'national', qualification: [], minAge: null, maxAge: null, sourcePortal: 'Portal', sourceUrl: 'https://example.com' }] }));
  const [job] = await api.jobs();
  expect(job.qualification).toEqual([]);
  expect(job.minAge).toBeNull();
  expect(job.sourceUrl).toBe('https://example.com');
});
