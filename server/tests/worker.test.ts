import { execFileSync } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.useRealTimers());
import worker from '../../worker/index';
import { getInitialPortalStatuses } from '../services/aggregator.js';

it.each([[[]], [[{ id: 'saved', status: 'ok' }]]])('returns default or stored portal statuses for meta', async statuses => {
 const db = { prepare: (sql: string) => ({ all: async () => ({ results: sql.includes('portal_statuses') ? statuses.map(status => ({data: JSON.stringify(status)})) : [] }), first: async () => null }), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/meta'), { DB: db as never, ASSETS: { fetch: vi.fn() } });
 const body = await response.json() as { portalStatuses: unknown[]; kpis: { portalsLive: number } };
 expect(body.portalStatuses).toEqual(statuses.length ? statuses : getInitialPortalStatuses());
 expect(body.kpis.portalsLive).toBe(statuses.length);
});

it('preserves failed portal metadata and empty trending, while accepting successful updates', async () => {
 const statements: { sql: string; values: unknown[] }[] = [];
 const db = { prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ sql, values }) }), batch: async (items: typeof statements) => { statements.push(...items); } };
 const sync = async (portalStatuses: object[], trending: object[]) => worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs: [], portalStatuses, trending }) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 await sync([{ id: 'failed', status: 'error', lastSyncedAt: '', fetchedCount: 0 }, { id: 'good', status: 'ok', lastSyncedAt: '', fetchedCount: 0 }], []);
 expect(statements.some(s => s.sql.startsWith('INSERT INTO meta'))).toBe(false);
 const upserts = statements.filter(s => s.sql.startsWith('INSERT INTO portal_statuses')).map(({ sql, values }) => {
  let index = 0;
  return sql.replace(/\?/g, () => `'${String(values[index++]).replace(/'/g, "''")}'`);
 });
 const output = execFileSync('sqlite3', [':memory:'], { input: `CREATE TABLE portal_statuses (id TEXT PRIMARY KEY, data TEXT);\nINSERT INTO portal_statuses VALUES ('failed', '{"status":"ok","lastSyncedAt":"old","fetchedCount":9}'), ('good', '{"status":"error","lastSyncedAt":"old","fetchedCount":9}');\n${upserts.join(';\n')};\nSELECT id, json_extract(data, '$.status'), json_extract(data, '$.lastSyncedAt'), json_extract(data, '$.fetchedCount') FROM portal_statuses ORDER BY id;`, encoding: 'utf8' });
 expect(output.trim().split('\n')).toEqual(['failed|error|old|9', 'good|ok||0']);
 statements.length = 0;
 await sync([{ id: 'free-job-alert-trending', status: 'ok' }], []);
 expect(statements.some(s => s.sql.startsWith('INSERT INTO meta'))).toBe(true);
});

it.each([
 ['ok', [], '[]'],
 ['ok', [{ title: 'fresh' }], '[{"title":"fresh"}]'],
 ['error', [{ title: 'fresh' }], undefined],
 [undefined, [{ title: 'fresh' }], undefined],
])('writes trending only when portal status is ok: %s', async (status, trending, expected) => {
 const statements: { sql: string; values: unknown[] }[] = [];
 const db = { prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ sql, values }) }), batch: async (items: typeof statements) => { statements.push(...items); } };
 const portalStatuses = status ? [{ id: 'free-job-alert-trending', status }] : [];
 const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs: [], portalStatuses, trending }) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(200);
 expect(statements.find(s => s.sql.startsWith('INSERT INTO meta'))?.values[0]).toBe(expected);
});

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

it('rejects the locally stored bookmarks filter', async () => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/jobs?bookmarkedOnly=true'), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(response.status).toBe(400);
 expect(await response.json()).toEqual({ error: 'bookmarkedOnly is unsupported on the Worker; bookmarks are stored locally in the browser.' });
 expect(db.prepare).not.toHaveBeenCalled();
});

it('uses indexed filters, returns jobs, and sets cache headers', async () => {
 const job = { id: '1', title: 'Notice', organization: 'Office', state: 'Bihar', category: 'Police', level: 'state', status: 'active', lastDate: '', postedAt: '2025-01-01', qualification: [], examCenters: [], vacancies: 1 };
 const statement = { bind: vi.fn().mockReturnThis(), all: vi.fn().mockResolvedValue({ results: [{ data: JSON.stringify(job) }] }), first: vi.fn() };
 const db = { prepare: vi.fn().mockReturnValue(statement), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/jobs?state=Bihar&category=Police'), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(db.prepare.mock.calls[0][0]).toContain("json_extract(data, '$.level') = 'national'");
 expect(statement.bind).toHaveBeenCalledWith('Bihar', 'All India', 'Police');
 expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
 expect(await response.json()).toEqual([job]);
});

it('retains missing listings and notices after expiry', async () => {
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-12-05T20:00:00Z'));
 const job = (id: string, sourcePortal: string, lastDate = '') => ({ id, sourcePortal, lastDate, title: id, organization: 'Office', state: 'Bihar', category: 'Police', level: 'state', status: 'active', postedAt: '2025-01-01', qualification: [], examCenters: [], vacancies: 1 });
 const jobs = new Map([job('stale', 'Success'), job('failed', 'Failed'), job('expired', 'Failed', '2026-11-05'), job('boundary', 'Success', '2026-11-06'), job('recent', 'Success', '2026-12-05'), job('today', 'Success', '2026-12-06'), job('soon', 'Success', '2026-12-13'), {...job('later', 'Success', '2026-12-14'), status: 'expired'}, job('updated', 'Success'), job('expired-update', 'Success', '2099-01-01'), ...['result', 'admit_card', 'answer_key'].map(status => ({...job(`old-${status}`, 'Success', '2000-01-01'), status}))].map(j => [j.id, j]));
 const db = {
  prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ sql, values, all: async () => ({ results: [...jobs.values()].map(j => ({ data: JSON.stringify(j) })) }), first: async () => { const j = jobs.get(String(values[0])); return j ? { data: JSON.stringify(j) } : null; } }), all: vi.fn(), first: vi.fn() }),
  batch: async (statements: { sql: string; values: unknown[] }[]) => {
   for (const { sql, values } of statements) {
    if (sql.startsWith('DELETE FROM jobs WHERE last_date')) { expect(values[0]).toBe('2026-12-06'); }
    if (sql.startsWith('DELETE FROM jobs WHERE last_date')) for (const [id, j] of jobs) { if (j.lastDate && j.lastDate < '2026-11-06' && !['result', 'admit_card', 'answer_key'].includes(j.status)) jobs.delete(id); }
    else if (sql.startsWith('DELETE FROM jobs WHERE json_extract')) for (const [id, j] of jobs) { if (j.sourcePortal === values[0] && !JSON.parse(String(values[1])).includes(id)) jobs.delete(id); }
    else if (sql.startsWith('INSERT INTO jobs')) { const j = JSON.parse(String(values[5])); jobs.set(j.id, j); }
    else if (sql.startsWith('UPDATE jobs SET status')) for (const j of jobs.values()) { if (j.lastDate && ['active', 'closing_soon', 'upcoming', 'expired'].includes(j.status)) j.status = j.lastDate < String(values[0]) ? 'expired' : j.lastDate <= '2026-12-13' ? 'closing_soon' : 'active'; }
   }
  },
 };
 const payload = { jobs: [job('updated', 'Success', '2099-01-01'), job('new', 'Success'), job('expired-new', 'Success', '2000-01-01'), job('expired-update', 'Success', '2000-01-01'), job('recent-new', 'Success', '2026-12-05'), {...job('new-result', 'Success', '2000-01-01'), status: 'result'}, {...job('new-admit', 'Success', '2000-01-01'), status: 'admit_card'}, {...job('new-answer', 'Success', '2000-01-01'), status: 'answer_key'}], portalStatuses: [{ id: 'success', name: 'Success', status: 'ok' }, { id: 'failed', name: 'Failed', status: 'error' }] };
 const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify(payload) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(200);
 expect([...jobs.keys()].sort()).toEqual(['boundary', 'expired', 'expired-new', 'expired-update', 'failed', 'later', 'new', 'new-admit', 'new-answer', 'new-result', 'old-admit_card', 'old-answer_key', 'old-result', 'recent', 'recent-new', 'soon', 'stale', 'today', 'updated']);
 expect(['recent', 'today', 'soon', 'later', 'old-result', 'old-admit_card', 'old-answer_key'].map(id => jobs.get(id)?.status)).toEqual(['expired', 'closing_soon', 'closing_soon', 'active', 'result', 'admit_card', 'answer_key']);
 expect(jobs.get('updated')?.lastDate).toBe('2099-01-01');
 const env = { DB: db as never, ASSETS: { fetch: vi.fn() } };
 const active = await worker.fetch(new Request('https://example.com/api/jobs?hideExpired=true'), env);
 expect((await active.json() as { id: string }[]).map(j => j.id)).not.toContain('recent');
 const all = await worker.fetch(new Request('https://example.com/api/jobs'), env);
 expect((await all.json() as { id: string }[]).map(j => j.id)).toContain('recent');
 const saved = await worker.fetch(new Request('https://example.com/api/jobs/expired'), env);
 expect((await saved.json() as { id: string; status: string })).toMatchObject({ id: 'expired', status: 'expired' });
});


it('recalculates retained job statuses using start and closing dates', async () => {
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-12-05T20:00:00Z'));
 let update = '';
 let bindings: unknown[] = [];
 const db = { prepare: (sql: string) => ({ bind: (...values: unknown[]) => { if (sql.startsWith('UPDATE jobs SET status')) { update = sql; bindings = values; } return {}; } }), batch: async () => {} };
 await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs: [], portalStatuses: [] }) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 const rows = [ ['future', '2026-12-07', '2026-12-20'], ['today', '2026-12-06', '2026-12-20'], ['today-timestamp', '2026-12-06T09:00:00Z', '2026-12-20'], ['past', '2026-12-05', '2026-12-20'], ['empty', '', '2026-12-20'], ['soon', '', '2026-12-13'], ['expired', '', '2026-12-05'], ['future-expired', '2026-12-07', '2026-12-05'], ['undated-past', '2026-12-05', ''], ['undated-today', '2026-12-06', ''], ['undated-future', '2026-12-07', ''], ['undated-empty', '', ''] ];
 const inserts = rows.map(([id, startDate, lastDate]) => `INSERT INTO jobs VALUES ('${id}', 'upcoming', '${lastDate}', '${JSON.stringify({ startDate, status: 'upcoming' })}');`).join('\n') + `\nINSERT INTO jobs VALUES ('unverified', 'unverified', '2026-12-13', '{"status":"unverified","title":"Notice"}');\nINSERT INTO jobs VALUES ('syllabus', 'syllabus', '2026-12-13', '{"status":"syllabus","title":"Exam notice"}');\nINSERT INTO jobs VALUES ('unverified-syllabus', 'unverified', '2026-12-20', '{"status":"unverified","title":"Exam Syllabus"}');`;
 const activeFuture = `INSERT INTO jobs VALUES ('active-future', 'active', '', '{"startDate":"2026-12-07","status":"active"}');`;
 let index = 0;
 const sql = update.replace(/\?/g, () => `'${String(bindings[index++])}'`);
 const output = execFileSync('sqlite3', [':memory:'], { input: `CREATE TABLE jobs (id TEXT, status TEXT, last_date TEXT, data TEXT);\n${inserts}\n${activeFuture}\n${sql};\nSELECT id, status, json_extract(data, '$.status') FROM jobs ORDER BY id;`, encoding: 'utf8' });
 expect(output.trim().split('\n')).toEqual(['active-future|upcoming|upcoming', 'empty|active|active', 'expired|expired|expired', 'future|upcoming|upcoming', 'future-expired|expired|expired', 'past|active|active', 'soon|closing_soon|closing_soon', 'syllabus|syllabus|syllabus', 'today|active|active', 'today-timestamp|active|active', 'undated-empty|upcoming|upcoming', 'undated-future|upcoming|upcoming', 'undated-past|active|active', 'undated-today|active|active', 'unverified|closing_soon|closing_soon', 'unverified-syllabus|unverified|unverified']);
});
