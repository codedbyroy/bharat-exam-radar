import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.useRealTimers());
import worker from '../../worker/index';
import type { JobPosting } from '../types.js';
import { getInitialPortalStatuses, updateStatus } from '../services/aggregator.js';

type RecordedStatement = { sql: string; values: unknown[] };

function recordSync() {
 const writes: RecordedStatement[] = [];
 const scan = vi.fn(async (): Promise<{ results: { data: string }[] }> => ({ results: [] }));
 const db = {
  prepare: (sql: string) => ({
   sql,
   values: [],
   all: scan,
   bind: (...values: unknown[]) => ({ sql, values, run: async () => { writes.push({ sql, values }); } }),
  }),
  batch: vi.fn(async (items: RecordedStatement[]) => {
   await Promise.resolve();
   writes.push(...items);
  }),
 };
 return { db, writes, scan };
}

const overviewJob = { id: 'notice', title: 'Notice', organization: 'Office', state: 'Bihar', category: 'Police', level: 'state', status: 'closing_soon', lastDate: '', postedAt: '2025-01-01', qualification: [], examCenters: ['Patna', 'Gaya'], vacancies: 2 };

it.each([[[]], [[{ id: 'saved', status: 'ok' }]]])('returns default or stored portal statuses for meta', async statuses => {
 const db = { prepare: (sql: string) => ({ all: async () => ({ results: sql.includes('portal_statuses') ? statuses.map(status => ({data: JSON.stringify(status)})) : [] }), first: async () => null }), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/meta'), { DB: db as never, ASSETS: { fetch: vi.fn() } });
 const body = await response.json() as { portalStatuses: unknown[]; kpis: { portalsLive: number } };
 expect(body.portalStatuses).toEqual(statuses.length ? statuses : getInitialPortalStatuses());
 expect(body.kpis.portalsLive).toBe(statuses.length);
});

it('serves precomputed overview with current portals and trending without scanning jobs', async () => {
 const overview = { facets: { state: { Bihar: 7 } }, states: ['Bihar'], examCenters: ['Patna'], kpis: { activeJobs: 7, closingThisWeek: 3, totalVacancies: 20 } };
 const portalStatuses = [{ id: 'online', status: 'ok' }, { id: 'offline', status: 'error' }];
 const trending = [{ title: 'Latest notice' }];
 const db = {
  prepare: vi.fn((sql: string) => ({
   first: async () => ({ value: JSON.stringify(sql.includes("'overview'") ? overview : trending) }),
   all: async () => ({ results: portalStatuses.map(status => ({ data: JSON.stringify(status) })) }),
  })),
  batch: vi.fn(),
 };
 const response = await worker.fetch(new Request('https://example.com/api/meta'), { DB: db as never, ASSETS: { fetch: vi.fn() } });
 expect(response.status).toBe(200);
 expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
 expect(await response.json()).toEqual({ ...overview, portalStatuses, trending, kpis: { ...overview.kpis, portalsLive: 1 } });
 expect(db.prepare).toHaveBeenNthCalledWith(1, "SELECT value FROM meta WHERE key = 'overview'");
 expect(db.prepare).not.toHaveBeenCalledWith('SELECT data FROM jobs');
});

it.each([null, { value: '{' }])('scans jobs when the stored overview is missing or invalid (%j)', async cached => {
 const db = {
  prepare: vi.fn((sql: string) => ({
   first: async () => sql.includes("'overview'") ? cached : null,
   all: async () => ({ results: sql === 'SELECT data FROM jobs' ? [{ data: JSON.stringify(overviewJob) }] : [] }),
  })),
  batch: vi.fn(),
 };
 const response = await worker.fetch(new Request('https://example.com/api/meta'), { DB: db as never, ASSETS: { fetch: vi.fn() } });
 expect(response.status).toBe(200);
 expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
 expect(await response.json()).toEqual({
  facets: { state: { Bihar: 1 }, category: { Police: 1 }, level: { state: 1 }, qualification: {}, examCenter: { Gaya: 1, Patna: 1 }, status: { closing_soon: 1 } },
  states: ['Bihar'], examCenters: ['Gaya', 'Patna'], portalStatuses: getInitialPortalStatuses(), trending: [],
  kpis: { activeJobs: 1, closingThisWeek: 1, totalVacancies: 2, portalsLive: 0 },
 });
 expect(db.prepare).toHaveBeenNthCalledWith(1, "SELECT value FROM meta WHERE key = 'overview'");
 expect(db.prepare).toHaveBeenCalledWith('SELECT data FROM jobs');
});

it('syncs 250 jobs in ordered chunks, rebuilds groups, and writes overview after ingest', async () => {
 vi.useFakeTimers();
 const syncedAt = '2026-12-05T20:00:00.000Z';
 vi.setSystemTime(new Date(syncedAt));
 const jobs = Array.from({ length: 250 }, (_, index) => ({
  ...overviewJob, id: `job-${index}`, canonicalExamKey: ['exam-a', 'exam-a', '', null][index],
 }));
 const retainedJob = { ...overviewJob, id: 'retained', state: 'Assam', examCenters: ['Guwahati'], status: 'expired', vacancies: 3 };
 const results = [overviewJob, retainedJob].map(job => ({ data: JSON.stringify(job) }));
 const { db, writes, scan } = recordSync();
 const deleteSql = "DELETE FROM portal_statuses WHERE id IN ('sarkari-result','rojgar-result') AND json_extract(data, '$.status') != 'ok'";
 const executeBatch = db.batch.getMockImplementation()!;
 db.batch.mockImplementation(async chunk => {
  expect(writes).toHaveLength((db.batch.mock.calls.length - 1) * 100);
  await executeBatch(chunk);
 });
 scan.mockImplementationOnce(async () => {
  expect(writes.at(-1)?.sql).toMatch(/^INSERT INTO exam_groups/);
  return { results };
 });
 const payload = { jobs, portalStatuses: [{ id: 'free-job-alert-trending', status: 'ok' }], trending: [] };
 const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify(payload) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(200);
 expect(response.headers.get('Cache-Control')).toBe('no-store');
 expect(await response.json()).toEqual({ jobs: 250, portalStatuses: 1 });
 expect(db.batch).toHaveBeenCalledTimes(3);
 expect(db.batch.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 100, 56]);
 expect(scan).toHaveBeenCalledTimes(1);
 expect(writes.slice(0, 250).map(({ values }) => values[0])).toEqual(jobs.map(job => job.id));
 expect(writes.slice(250).map(({ sql }) => sql)).toEqual([
  expect.stringMatching(/^UPDATE jobs SET status/),
  expect.stringMatching(/^INSERT INTO portal_statuses/),
  expect.stringContaining("'trending'"),
  deleteSql,
  'DELETE FROM exam_groups',
  expect.stringMatching(/^INSERT INTO exam_groups/),
  expect.stringContaining("'overview'"),
 ]);
 const schema = ['0001_init', '0002_exam_groups_and_indexes'].map(name =>
  readFileSync(new URL(`../../migrations/${name}.sql`, import.meta.url), 'utf8')).join('\n');
 const syncSql = writes.map(({ sql, values }) => {
  let index = 0;
  return sql.replace(/\?/g, () => `'${String(values[index++]).replace(/'/g, "''")}'`);
 }).join(';\n');
 const groups = execFileSync('sqlite3', ['-bail', ':memory:'], {
  input: `${schema}
INSERT INTO jobs VALUES ('retained-a', 'result', '', '', '', '{"canonicalExamKey":"exam-a"}'),
 ('retained-b', 'result', '', '', '', '{"canonicalExamKey":"exam-b"}'),
 ('job-2', 'active', '', '', '', '{"canonicalExamKey":"stale"}');
INSERT INTO exam_groups VALUES ('stale', 1, 'old');
${syncSql};
SELECT * FROM exam_groups ORDER BY canonical_exam_key;`,
  encoding: 'utf8',
 });
 expect(groups.trim().split('\n')).toEqual([`exam-a|3|${syncedAt}`, `exam-b|1|${syncedAt}`]);
 expect(JSON.parse(String(writes.find(s => s.sql.includes("'overview'"))?.values[0]))).toEqual({
  facets: { state: { Assam: 1, Bihar: 1 }, category: { Police: 2 }, level: { state: 2 }, qualification: {}, examCenter: { Gaya: 1, Guwahati: 1, Patna: 1 }, status: { closing_soon: 1, expired: 1 } },
  states: ['Assam', 'Bihar'], examCenters: ['Gaya', 'Guwahati', 'Patna'],
  kpis: { activeJobs: 1, closingThisWeek: 1, totalVacancies: 5 },
 });
});

it('keeps both exam-group rebuild statements together at a sync batch boundary', async () => {
 const { db } = recordSync();
 const jobs = Array.from({ length: 97 }, (_, index) => ({ ...overviewJob, id: `job-${index}` }));
 const response = await worker.fetch(new Request('https://example.com/api/sync', {
  method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs, portalStatuses: [] }),
 }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(200);
 expect(db.batch.mock.calls.map(([chunk]) => chunk.length)).toEqual([99, 2]);
 expect(db.batch.mock.calls[1][0].map(({ sql }) => sql)).toEqual([
  'DELETE FROM exam_groups', expect.stringMatching(/^INSERT INTO exam_groups/),
 ]);
});

it('preserves failed portal metadata and empty trending, while accepting successful updates', async () => {
 const { db, writes: statements } = recordSync();
 const sync = async (portalStatuses: object[], trending: object[]) => worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs: [], portalStatuses, trending }) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 await sync([{ id: 'failed', status: 'error', lastSyncedAt: '', fetchedCount: 0 }, { id: 'good', status: 'ok', lastSyncedAt: '', fetchedCount: 0 }], []);
 expect(statements.some(s => s.sql.includes("'trending'"))).toBe(false);
 expect(statements.some(s => s.sql.includes("'overview'"))).toBe(true);
 const upserts = statements.filter(s => s.sql.startsWith('INSERT INTO portal_statuses')).map(({ sql, values }) => {
  let index = 0;
  return sql.replace(/\?/g, () => `'${String(values[index++]).replace(/'/g, "''")}'`);
 });
 const output = execFileSync('sqlite3', [':memory:'], { input: `CREATE TABLE portal_statuses (id TEXT PRIMARY KEY, data TEXT);\nINSERT INTO portal_statuses VALUES ('failed', '{"status":"ok","lastSyncedAt":"old","fetchedCount":9}'), ('good', '{"status":"error","lastSyncedAt":"old","fetchedCount":9}');\n${upserts.join(';\n')};\nSELECT id, json_extract(data, '$.status'), json_extract(data, '$.lastSyncedAt'), json_extract(data, '$.fetchedCount') FROM portal_statuses ORDER BY id;`, encoding: 'utf8' });
 expect(output.trim().split('\n')).toEqual(['failed|error|old|9', 'good|ok||0']);
 statements.length = 0;
 await sync([{ id: 'free-job-alert-trending', status: 'ok' }], []);
 expect(statements.some(s => s.sql.includes("'trending'"))).toBe(true);
});

it.each([
 ['ok', [], '[]'],
 ['ok', [{ title: 'fresh' }], '[{"title":"fresh"}]'],
 ['error', [{ title: 'fresh' }], undefined],
 [undefined, [{ title: 'fresh' }], undefined],
])('writes trending only when portal status is ok: %s', async (status, trending, expected) => {
 const { db, writes: statements } = recordSync();
 const portalStatuses = status ? [{ id: 'free-job-alert-trending', status }] : [];
 const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs: [], portalStatuses, trending }) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(200);
 expect(statements.find(s => s.sql.includes("'trending'"))?.values[0]).toBe(expected);
});

it('requires a configured bearer secret before accepting sync', async () => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const env = { DB: db, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' };
 for (const authorization of ['', 'Bearer wrong']) {
  const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization }, body: '{}' }), env);
  expect(response.status).toBe(401);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
 }
 expect(db.prepare).not.toHaveBeenCalled();
 for (const body of ['{}', '{']) {
  const response = await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body }), env);
  expect(response.status).toBe(400);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
 }
});

it('serves health with no-store', async () => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/health'), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(response.status).toBe(200);
 expect(response.headers.get('Cache-Control')).toBe('no-store');
});

it.each([
 ['GET', '/api/bookmarks'], ['POST', '/api/bookmarks'], ['DELETE', '/api/bookmarks/notice'],
 ['GET', '/api/profile'], ['PUT', '/api/profile'],
])('reports browser-only storage for %s %s', async (method, path) => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const response = await worker.fetch(new Request(`https://example.com${path}`, { method }), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(response.status).toBe(501);
 expect(response.headers.get('Cache-Control')).toBe('no-store');
 expect(await response.json()).toEqual({ error: 'Bookmarks and profiles are stored locally in the browser on the Worker deployment.' });
 expect(db.prepare).not.toHaveBeenCalled();
 expect(db.batch).not.toHaveBeenCalled();
});

it.each([
 ['status', '"closed-ish"'], ['category', '"Other"'], ['level', '"district"'],
 ['vacancies', '-1'], ['vacancies', '1.5'], ['vacancies', '1e999'],
 ['vacancies', 'null'], ['vacancies', '"2"'], ['vacancies', '9007199254740992'],
 ['startDate', '20270101'], ['startDate', 'null'], ['startDate', '"2027-02-30"'],
])('rejects invalid sync %s (%s) before preparing any D1 work', async (field, value) => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const invalid = `${JSON.stringify(overviewJob).slice(0, -1)},"${field}":${value}}`;
 const body = `{"jobs":[${JSON.stringify(overviewJob)},${invalid}],"portalStatuses":[]}`;
 const response = await worker.fetch(new Request('https://example.com/api/sync', {
  method: 'POST', headers: { authorization: 'Bearer secret' }, body,
 }), { DB: db, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(400);
 expect(await response.json()).toEqual({ error: `Invalid sync payload: jobs[1].${field}` });
 expect(db.prepare).not.toHaveBeenCalled();
 expect(db.batch).not.toHaveBeenCalled();
});

it('accepts zero and maximum safe integer vacancies', async () => {
 const { db, writes } = recordSync();
 const jobs = [
  { ...overviewJob, id: 'zero', vacancies: 0, status: 'expired' },
  { ...overviewJob, id: 'max', vacancies: Number.MAX_SAFE_INTEGER, level: 'national', category: 'UPSC' },
 ];
 const response = await worker.fetch(new Request('https://example.com/api/sync', {
  method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs, portalStatuses: [] }),
 }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 expect(response.status).toBe(200);
 expect(writes.filter(({ sql }) => sql.startsWith('INSERT INTO jobs')).map(({ values }) => JSON.parse(String(values[5])))).toEqual(jobs);
});

it('rejects the locally stored bookmarks filter', async () => {
 const db = { prepare: vi.fn(), batch: vi.fn() };
 const response = await worker.fetch(new Request('https://example.com/api/jobs?bookmarkedOnly=true'), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(response.status).toBe(400);
 expect(await response.json()).toEqual({ error: 'bookmarkedOnly is unsupported on the Worker; bookmarks are stored locally in the browser.' });
 expect(db.prepare).not.toHaveBeenCalled();
});

it.each([
 [undefined, undefined],
 ['all', undefined],
 ['unknown', undefined],
 ['national', 'national'],
 ['state', 'state'],
])('uses indexed filters, returns jobs, and sets cache headers for level %s', async (level, expectedLevel) => {
 const job = { ...overviewJob, level: expectedLevel ?? 'state' };
 const statement = { bind: vi.fn().mockReturnThis(), all: vi.fn().mockResolvedValue({ results: [{ data: JSON.stringify(job) }] }), first: vi.fn(), run: vi.fn() };
 const db = { prepare: vi.fn().mockReturnValue(statement), batch: vi.fn() };
 const url = new URL('https://example.com/api/jobs?state=Bihar&category=Police');
 if (level !== undefined) url.searchParams.set('level', level);
 const response = await worker.fetch(new Request(url), { DB: db, ASSETS: { fetch: vi.fn() } });
 const sql = "SELECT data FROM jobs WHERE (state = ? COLLATE NOCASE OR state = ? COLLATE NOCASE OR json_extract(data, '$.level') = 'national' COLLATE NOCASE) AND category COLLATE NOCASE IN (?)";
 expect(db.prepare).toHaveBeenCalledWith(expectedLevel ? `${sql} AND json_extract(data, '$.level') = ?` : sql);
 expect(statement.bind).toHaveBeenCalledWith('Bihar', 'All India', 'Police', ...(expectedLevel ? [expectedLevel] : []));
 expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
 expect(await response.json()).toEqual([job]);
});

it.each([true, false])('reads exam summaries from exam_groups (found: %s)', async found => {
 const key = 'ssc cgl';
 const statement = {
  bind: vi.fn().mockReturnThis(),
  first: vi.fn().mockResolvedValue(found ? { canonical_exam_key: key, phase_count: 3 } : null),
 };
 const db = { prepare: vi.fn().mockReturnValue(statement), batch: vi.fn() };
 const response = await worker.fetch(new Request(`https://example.com/api/exams/${encodeURIComponent(key)}`), { DB: db, ASSETS: { fetch: vi.fn() } });
 expect(db.prepare).toHaveBeenCalledTimes(1);
 expect(db.prepare).toHaveBeenCalledWith('SELECT canonical_exam_key, phase_count FROM exam_groups WHERE canonical_exam_key = ?');
 expect(statement.bind).toHaveBeenCalledWith(key);
 expect(response.status).toBe(found ? 200 : 404);
 expect(await response.json()).toEqual(found ? { canonicalExamKey: key, phaseCount: 3 } : { error: 'Exam group not found' });
});

it('retains missing listings and notices after expiry', async () => {
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-12-05T20:00:00Z'));
 const job = (id: string, sourcePortal: string, lastDate = '') => ({ id, sourcePortal, lastDate, title: id, organization: 'Office', state: 'Bihar', category: 'Police', level: 'state', status: 'active', postedAt: '2025-01-01', qualification: [], examCenters: [], vacancies: 1 });
 const jobs = new Map([job('stale', 'Success'), job('failed', 'Failed'), job('expired', 'Failed', '2026-11-05'), job('boundary', 'Success', '2026-11-06'), job('recent', 'Success', '2026-12-05'), job('today', 'Success', '2026-12-06'), job('soon', 'Success', '2026-12-13'), {...job('later', 'Success', '2026-12-14'), status: 'expired'}, job('updated', 'Success'), job('expired-update', 'Success', '2099-01-01'), ...['result', 'admit_card', 'answer_key'].map(status => ({...job(`old-${status}`, 'Success', '2000-01-01'), status}))].map(j => [j.id, j]));
 const db = {
  prepare: (sql: string) => ({ sql, bind: (...values: unknown[]) => ({ sql, values, all: async () => ({ results: [...jobs.values()].map(j => ({ data: JSON.stringify(j) })) }), first: async () => { const j = jobs.get(String(values[0])); return j ? { data: JSON.stringify(j) } : null; }, run: vi.fn() }), all: async () => ({ results: [...jobs.values()].map(j => ({ data: JSON.stringify(j) })) }), first: vi.fn() }),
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
 expect(saved.status).toBe(200);
 expect(saved.headers.get('Cache-Control')).toBe('public, max-age=300');
 expect((await saved.json() as { id: string; status: string })).toMatchObject({ id: 'expired', status: 'expired' });
});


it('recalculates retained job statuses with Express parity for application deadlines', async () => {
 vi.useFakeTimers();
 vi.setSystemTime(new Date('2026-12-05T20:00:00Z'));
 let update = '';
 let bindings: unknown[] = [];
 const db = { prepare: (sql: string) => ({ all: async () => ({ results: [] }), bind: (...values: unknown[]) => { if (sql.startsWith('UPDATE jobs SET status')) { update = sql; bindings = values; } return { run: vi.fn() }; } }), batch: async () => {} };
 await worker.fetch(new Request('https://example.com/api/sync', { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ jobs: [], portalStatuses: [] }) }), { DB: db as never, ASSETS: { fetch: vi.fn() }, SYNC_SECRET: 'secret' });
 const rows = [ ['future', '2026-12-07', '2026-12-20'], ['today', '2026-12-06', '2026-12-20'], ['today-timestamp', '2026-12-06T09:00:00Z', '2026-12-20'], ['past', '2026-12-05', '2026-12-20'], ['empty', '', '2026-12-20'], ['soon', '', '2026-12-13'], ['expired', '', '2026-12-05'], ['future-expired', '2026-12-07', '2026-12-05'], ['undated-past', '2026-12-05', ''], ['undated-today', '2026-12-06', ''], ['undated-future', '2026-12-07', ''], ['undated-empty', '', ''] ];
 rows.push(['due-today', '', '2026-12-06'], ['due-today-timestamp', '', '2026-12-06T23:00:00Z'], ['invalid', '', 'invalid'], ['invalid-calendar', '', '2026-02-30']);
 const inserts = rows.map(([id, startDate, lastDate]) => `INSERT INTO jobs VALUES ('${id}', 'upcoming', '${lastDate}', '${JSON.stringify({ startDate, status: 'upcoming' })}');`).join('\n') + `\nINSERT INTO jobs VALUES ('unverified', 'unverified', '2026-12-13', '{"status":"unverified","title":"Notice"}');\nINSERT INTO jobs VALUES ('syllabus', 'syllabus', '2026-12-13', '{"status":"syllabus","title":"Exam notice"}');\nINSERT INTO jobs VALUES ('unverified-syllabus', 'unverified', '2026-12-20', '{"status":"unverified","title":"Exam Syllabus"}');`;
 const activeFuture = `INSERT INTO jobs VALUES ('active-future', 'active', '', '{"startDate":"2026-12-07","status":"active"}');`;
 let index = 0;
 const sql = update.replace(/\?/g, () => `'${String(bindings[index++])}'`);
 const output = execFileSync('sqlite3', [':memory:'], { input: `CREATE TABLE jobs (id TEXT, status TEXT, last_date TEXT, data TEXT);\n${inserts}\n${activeFuture}\n${sql};\nSELECT id, status, json_extract(data, '$.status') FROM jobs ORDER BY id;`, encoding: 'utf8' });
 const expected = rows.map(([id, startDate, lastDate]) => {
  const job = { title: 'Notice', startDate, lastDate, status: 'upcoming' } as JobPosting;
  // The Worker retains an existing upcoming status when both dates are absent.
  if (id !== 'undated-empty') updateStatus(job);
  return `${id}|${job.status}|${job.status}`;
 });
 expect(output.trim().split('\n').sort()).toEqual([...expected,
  'active-future|upcoming|upcoming', 'syllabus|syllabus|syllabus',
  'unverified|closing_soon|closing_soon', 'unverified-syllabus|unverified|unverified',
 ].sort());
 expect(expected).toEqual(expect.arrayContaining([
  'expired|expired|expired', 'due-today|closing_soon|closing_soon', 'future|upcoming|upcoming',
 ]));
});
