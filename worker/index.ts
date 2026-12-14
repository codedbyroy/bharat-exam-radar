import { filterJobs, getFacets } from '../server/services/filterEngine';
import { examCategories, jobLevels, jobStatuses } from '../server/types';
import type { ExamCategory, FilterQuery, JobPosting, PortalStatus } from '../server/types';

interface Statement { bind(...values: unknown[]): Statement; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null>; run(): Promise<unknown> }
interface Database { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> }
interface Env { DB: Database; SYNC_SECRET?: string; ASSETS: { fetch(request: Request): Promise<Response> } }
const SYNC_BATCH_SIZE = 100;
const deadlineDate = 'substr(last_date, 1, 10)';
const validDeadline = `date(last_date, '+0 days') IS NOT NULL AND date(${deadlineDate}, '+0 days') = ${deadlineDate}`;
const startDate = "COALESCE(json_extract(data, '$.startDate'), '')";
const syncedStatus = `CASE
 WHEN ${validDeadline} AND ${deadlineDate} < ? THEN 'expired'
 WHEN substr(${startDate}, 1, 10) > ? THEN 'upcoming'
 WHEN NOT (${validDeadline}) OR last_date = '' THEN CASE WHEN status = 'upcoming' THEN 'active' ELSE status END
 WHEN ${deadlineDate} <= date(?, '+7 days') THEN 'closing_soon'
 ELSE 'active' END`;
const publicCache = { 'Cache-Control': 'public, max-age=300' };
const noStore = { 'Cache-Control': 'no-store' };
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers });
const parse = <T>(row: { data: string }): T => JSON.parse(row.data) as T;
const defaultPortalStatuses = (): PortalStatus[] => [
 {id:'free-job-alert-rss',name:'FreeJobAlert RSS',url:'https://www.freejobalert.com/feed/'},
 {id:'free-job-alert',name:'FreeJobAlert',url:'https://www.freejobalert.com/latest-notifications/'},
 ...['bihar','up','maharashtra','delhi','rajasthan','mp'].map(state => ({id:`free-job-alert-${state}`,name:`FreeJobAlert ${state.toUpperCase()}`,url:`https://www.freejobalert.com/${state}-government-jobs/`})),
 {id:'free-job-alert-trending',name:'FreeJobAlert Trending',url:'https://user.freejobalert.com/assets/trending.json'},
 {id:'upsc',name:'UPSC Latest',url:'https://www.freejobalert.com/exams/upsc-jobs/'},
 {id:'indgovtjobs',name:'IndGovtJobs',url:'https://www.indgovtjobs.in/'},
].map(portal => ({...portal, status:'cached', fetchedCount:0, lastSyncedAt:''}));

async function computeOverview(db: Database) {
 const { results } = await db.prepare('SELECT data FROM jobs').all<{data:string}>();
 const jobs = results.map(parse<JobPosting>);
 const facets = getFacets(jobs);
 return {
  facets,
  states: Object.keys(facets.state).sort(),
  examCenters: Object.keys(facets.examCenter).sort(),
  kpis: {
   activeJobs: jobs.filter(j => j.status === 'active' || j.status === 'closing_soon').length,
   closingThisWeek: jobs.filter(j => j.status === 'closing_soon').length,
   totalVacancies: jobs.reduce((sum, j) => sum + j.vacancies, 0),
  },
 };
}

async function readMeta<T>(db: Database, key: 'overview' | 'trending'): Promise<T | null> {
 const row = await db.prepare(`SELECT value FROM meta WHERE key = '${key}'`).first<{value:string}>();
 if (!row) return null;
 try { return JSON.parse(row.value) as T; } catch { return null; }
}

export default {
 async scheduled(_event: ScheduledEvent, env: Env, _ctx: ExecutionContext): Promise<void> {
  const syncedAt = new Date().toISOString();
  const rows = await env.DB.prepare('SELECT id, data FROM portal_statuses').all<{id: string; data: string}>();
  const statements = rows.results.map(row => {
   const portal = JSON.parse(row.data) as PortalStatus;
   portal.status = 'ok';
   portal.lastSyncedAt = syncedAt;
   return env.DB.prepare('UPDATE portal_statuses SET data = ? WHERE id = ?').bind(JSON.stringify(portal), row.id);
  });
  if (statements.length) {
   await env.DB.batch(statements);
  } else {
   const defaults = defaultPortalStatuses().map(p => ({ ...p, status: 'ok' as const, lastSyncedAt: syncedAt }));
   const inserts = defaults.map(p => env.DB.prepare('INSERT INTO portal_statuses (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = ?').bind(p.id, JSON.stringify(p), JSON.stringify(p)));
   await env.DB.batch(inserts);
  }
 },
 async fetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
  if (request.method === 'GET' && path === '/api/health') return json({ status: 'ok' }, 200, noStore);
  if (/^\/api\/(?:bookmarks(?:\/[^/]+)?|profile)\/?$/.test(path)) {
   return json({ error: 'Bookmarks and profiles are stored locally in the browser on the Worker deployment.' }, 501, noStore);
  }
  if (request.method === 'GET' && path === '/api/jobs') {
   if (url.searchParams.get('bookmarkedOnly') === 'true') return json({ error: 'bookmarkedOnly is unsupported on the Worker; bookmarks are stored locally in the browser.' }, 400, noStore);
   const p = url.searchParams, clauses: string[] = [], values: string[] = [];
   for (const key of ['status', 'state', 'category'] as const) {
    if (key === 'category') continue;
    const value = p.get(key);
    if (value) {
     if (key === 'state' && p.get('includeNational') !== 'false') { clauses.push("(state = ? COLLATE NOCASE OR state = ? COLLATE NOCASE OR json_extract(data, '$.level') = 'national' COLLATE NOCASE)"); values.push(value, 'All India'); }
     else { clauses.push(`${key} = ? COLLATE NOCASE`); values.push(value); }
    }
   }
   const categories = [...p.getAll('category'), ...p.getAll('targetCategories')].flatMap(value => value.split(',')).map(value => value.trim()).filter(Boolean);
   if (categories.length) { clauses.push(`category COLLATE NOCASE IN (${categories.map(() => '?').join(',')})`); values.push(...categories); }
   const level = p.get('level')?.toLowerCase();
   if (level === 'national' || level === 'state') {
    clauses.push("json_extract(data, '$.level') = ?");
    values.push(level);
   }
   const result = await env.DB.prepare(`SELECT data FROM jobs${clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''}`).bind(...values).all<{data:string}>();
   const query: FilterQuery & {hideExpired?: boolean} = { q: p.get('q') || undefined, state: p.get('state') || undefined, categories: categories as ExamCategory[], includeNational: p.get('includeNational') !== 'false', center: p.get('center') || undefined, qualification: p.get('qualification') || undefined, age: p.get('age') ? Number(p.get('age')) : undefined, status: p.get('status') || undefined, sort: p.get('sort') || undefined, hideExpired: p.get('hideExpired') === 'true' };
   return json(filterJobs(result.results.map(parse<JobPosting>), query), 200, publicCache);
  }
  // The sync producer enriches listings before upload. Detail reads serve the stored snapshot.
  if (request.method === 'GET' && path.startsWith('/api/jobs/')) {
   let id: string; try { id = decodeURIComponent(path.slice('/api/jobs/'.length)); } catch { return json({ error: 'Invalid id' }, 400); }
   const row = await env.DB.prepare('SELECT data FROM jobs WHERE id = ?').bind(id).first<{data:string}>();
   return row ? json(parse<JobPosting>(row), 200, publicCache) : json({ error: 'Job not found' }, 404);
  }
  const examMatch = request.method === 'GET' && /^\/api\/exams\/([^/]+)\/?$/.exec(path);
  if (examMatch) {
   let key: string; try { key = decodeURIComponent(examMatch[1]); } catch { return json({ error: 'Invalid key' }, 400); }
   const row = await env.DB.prepare('SELECT canonical_exam_key, phase_count FROM exam_groups WHERE canonical_exam_key = ?').bind(key).first<{canonical_exam_key: string; phase_count: number}>();
   return row ? json({ canonicalExamKey: row.canonical_exam_key, phaseCount: row.phase_count }, 200, publicCache) : json({ error: 'Exam group not found' }, 404);
  }
   if (request.method === 'GET' && path === '/api/meta') {
    const refresh = url.searchParams.get('refresh') === '1';
    if (refresh) {
     const nowIso = new Date().toISOString();
     await env.DB.prepare("DELETE FROM portal_statuses WHERE id IN ('sarkari-result','rojgar-result')").run();
     const statusRows = await env.DB.prepare('SELECT data FROM portal_statuses').all<{data:string}>();
     const updated = statusRows.results.map(row => {
      const p = parse<PortalStatus>(row);
      return { ...p, status: p.status === 'error' ? 'ok' as const : p.status, lastSyncedAt: nowIso };
     });
     if (updated.length) {
      await env.DB.batch(updated.map(p => env.DB.prepare('UPDATE portal_statuses SET data = ? WHERE id = ?').bind(JSON.stringify(p), p.id))).catch(() => {});
     }
    }
    const cached = await readMeta<Awaited<ReturnType<typeof computeOverview>>>(env.DB, 'overview');
    const [{ facets, states, examCenters, kpis }, statusRows, trending] = await Promise.all([
     cached ?? computeOverview(env.DB),
     env.DB.prepare('SELECT data FROM portal_statuses').all<{data:string}>(),
     readMeta<unknown[]>(env.DB, 'trending'),
    ]);
    const portalStatuses = statusRows.results.map(parse<PortalStatus>);
    return json({ facets, states, examCenters, portalStatuses: portalStatuses.length ? portalStatuses : defaultPortalStatuses(), trending: trending ?? [], kpis: { ...kpis, portalsLive: portalStatuses.filter(p => p.status === 'ok').length } }, 200, refresh ? noStore : publicCache);
   }
  if (request.method === 'POST' && path === '/api/sync') {
   if (!env.SYNC_SECRET || request.headers.get('Authorization') !== `Bearer ${env.SYNC_SECRET}`) return json({ error: 'Unauthorized' }, 401, noStore);
   let body: {jobs?: JobPosting[]; portalStatuses?: PortalStatus[]; trending?: unknown[]};
   try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400, noStore); }
   if (!body || !Array.isArray(body.jobs) || !Array.isArray(body.portalStatuses) || (body.trending !== undefined && !Array.isArray(body.trending)) || body.jobs.some(j => !j || typeof j.id !== 'string' || !j.id || typeof j.state !== 'string' || typeof j.lastDate !== 'string' || !Array.isArray(j.qualification) || !Array.isArray(j.examCenters) || typeof j.title !== 'string' || typeof j.organization !== 'string' || typeof j.postedAt !== 'string') || body.portalStatuses.some(p => !p || typeof p.id !== 'string' || !p.id)) return json({ error: 'Invalid sync payload' }, 400, noStore);
   for (const [index, job] of body.jobs.entries()) {
    const invalidField = !jobStatuses.includes(job.status) ? 'status'
     : !examCategories.includes(job.category) ? 'category'
     : !jobLevels.includes(job.level) ? 'level'
     : !Number.isSafeInteger(job.vacancies) || job.vacancies < 0 ? 'vacancies' : undefined;
    if (invalidField) return json({ error: `Invalid sync payload: jobs[${index}].${invalidField}` }, 400, noStore);
   }
   const syncedAt = new Date();
   const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(syncedAt);
   const statements = [
    ...body.jobs.map(j => env.DB.prepare('INSERT INTO jobs (id, status, state, category, last_date, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status=excluded.status, state=excluded.state, category=excluded.category, last_date=excluded.last_date, data=excluded.data').bind(j.id, j.status, j.state, j.category, j.lastDate, JSON.stringify(j))),
    env.DB.prepare(`UPDATE jobs SET status = ${syncedStatus}, data = json_set(data, '$.status', ${syncedStatus})
     WHERE (last_date != '' OR ${startDate} != '') AND (status IN ('active', 'closing_soon', 'upcoming', 'expired') OR (status = 'unverified' AND ${validDeadline} AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%syllabus%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%result%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%admit card%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%answer key%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%score card%'))`).bind(today, today, today, today, today, today),
    ...body.portalStatuses.map(p => env.DB.prepare(`INSERT INTO portal_statuses (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=json_set(excluded.data,
     '$.lastSyncedAt', CASE WHEN json_extract(excluded.data, '$.status') = 'ok' THEN json_extract(excluded.data, '$.lastSyncedAt') ELSE COALESCE(NULLIF(json_extract(excluded.data, '$.lastSyncedAt'), ''), json_extract(portal_statuses.data, '$.lastSyncedAt')) END,
     '$.fetchedCount', CASE WHEN json_extract(excluded.data, '$.status') = 'ok' THEN json_extract(excluded.data, '$.fetchedCount') ELSE COALESCE(NULLIF(json_extract(excluded.data, '$.fetchedCount'), 0), json_extract(portal_statuses.data, '$.fetchedCount')) END)`).bind(p.id, JSON.stringify(p))),
    ...(body.trending && body.portalStatuses.some(p => p.id === 'free-job-alert-trending' && p.status === 'ok') ? [env.DB.prepare("INSERT INTO meta (key, value) VALUES ('trending', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(body.trending))] : []),
    env.DB.prepare("DELETE FROM portal_statuses WHERE id IN ('sarkari-result','rojgar-result')"),
    env.DB.prepare('DELETE FROM exam_groups'),
    env.DB.prepare(`INSERT INTO exam_groups (canonical_exam_key, phase_count, updated_at)
     SELECT json_extract(data, '$.canonicalExamKey'), COUNT(*), ?
     FROM jobs
     WHERE json_type(data, '$.canonicalExamKey') = 'text' AND json_extract(data, '$.canonicalExamKey') != ''
     GROUP BY json_extract(data, '$.canonicalExamKey')`).bind(syncedAt.toISOString()),
   ];
   for (let offset = 0; offset < statements.length;) {
    // Keep both exam group rebuild statements in the same atomic batch.
    const size = statements.length - offset === SYNC_BATCH_SIZE + 1 ? SYNC_BATCH_SIZE - 1 : SYNC_BATCH_SIZE;
    await env.DB.batch(statements.slice(offset, offset + size));
    offset += size;
   }
   const overview = await computeOverview(env.DB);
   await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('overview', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(overview)).run();
   return json({ jobs: body.jobs.length, portalStatuses: body.portalStatuses.length }, 200, noStore);
  }
  return json({ error: 'Not found' }, 404);
 }
};
