import { expect, it, vi } from 'vitest';
import worker from '../../worker/index';

it('requires a configured bearer secret before accepting sync', async () => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const env = { DB: db, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' };
 for (const authorization of ['', 'Bearer wrong']) {
  const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization }, body: '{}' }), env);
  expect(response.status).toBe(401);
 }
 expect(db.prepare).not.toHaveBeenCalled();
 const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: '{}' }), env);
 expect(response.status).toBe(400);
});

it('uses indexed filters, returns jobs, and sets cache headers', async () => {
 const job = { id: '1', title: 'Notice', organization: 'Office', state: 'Bihar', category: 'Police', level: 'state', status: 'active', lastDate: '', postedAt: '2025-01-01', qualification: [], examCenters: [], vacancies: 1 };
 const statement = { bind: vi.fn().mockReturnThis(), all: vi.fn().mockResolvedValue({ results: [{ data: JSON.stringify(job) }] }), first: vi.fn() };
 const db = { prepare: vi.fn().mockReturnValue(statement), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/jobs?state=Bihar&category=Police'), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(db.prepare.mock.calls[0][0]).toContain('state = ?');
 expect(statement.bind).toHaveBeenCalledWith('Bihar', 'All India', 'Police');
 expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
 expect(await response.json()).toEqual([job]);
});
