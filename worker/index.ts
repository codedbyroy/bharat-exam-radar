import { filterJobs, getFacets } from '../server/services/filterEngine';
import type { ExamCategory, FilterQuery, JobPosting, PortalStatus } from '../server/types';

interface Statement { bind(...values: unknown[]): Statement; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null>; run(): Promise<unknown> }
interface Database { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> }
interface Env { DB: Database; SYNC_SECRET?: string; ASSETS: { fetch(request: Request): Promise<Response> } }
const SYNC_BATCH_SIZE = 100;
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
 {id:'sarkari-result',name:'Sarkari Result',url:'https://www.sarkariresult.com/latestjob.php'},
 {id:'rojgar-result',name:'Rojgar Result',url:'https://www.rojgarresult.com/'},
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
 async fetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
  if (request.method === 'GET' && path === '/api/health') return json({ status: 'ok' }, 200, noStore);
  if (request.method === 'GET' && path === '/api/jobs') {
   if (url.searchParams.get('bookmarkedOnly') === 'true') return json({ error: 'bookmarkedOnly is unsupported on the Worker; bookmarks are stored locally in the browser.' }, 400);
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
   if (categories.length) {
    const targets = categories.map(() => 'SELECT ? AS target').join(' UNION ALL ');
    clauses.push(`EXISTS (SELECT 1 FROM (${targets}) WHERE category COLLATE NOCASE = target OR EXISTS (SELECT 1 FROM json_each(COALESCE(json_extract(data, '$.categories'), '[]')) WHERE value COLLATE NOCASE = target))`);
    values.push(...categories);
   }
   const result = await env.DB.prepare(`SELECT data FROM jobs${clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''}`).bind(...values).all<{data:string}>();
   const query: FilterQuery & {hideExpired?: boolean} = { q: p.get('q') || undefined, level: p.get('level') || undefined, state: p.get('state') || undefined, categories: categories as ExamCategory[], includeNational: p.get('includeNational') !== 'false', center: p.get('center') || undefined, qualification: p.get('qualification') || undefined, age: p.get('age') ? Number(p.get('age')) : undefined, status: p.get('status') || undefined, sort: p.get('sort') || undefined, hideExpired: p.get('hideExpired') === 'true' };
   return json(filterJobs(result.results.map(parse<JobPosting>), query), 200, publicCache);
  }
  if (request.method === 'GET' && path.startsWith('/api/jobs/')) {
   let id: string; try { id = decodeURIComponent(path.slice('/api/jobs/'.length)); } catch { return json({ error: 'Invalid id' }, 400); }
   const row = await env.DB.prepare('SELECT data FROM jobs WHERE id = ?').bind(id).first<{data:string}>();
   return row ? json(parse<JobPosting>(row), 200, publicCache) : json({ error: 'Job not found' }, 404);
  }
  if (request.method === 'GET' && path === '/api/meta') {
   const cached = await readMeta<Awaited<ReturnType<typeof computeOverview>>>(env.DB, 'overview');
   const [{ facets, states, examCenters, kpis }, statusRows, trending] = await Promise.all([
    cached ?? computeOverview(env.DB),
    env.DB.prepare('SELECT data FROM portal_statuses').all<{data:string}>(),
    readMeta<unknown[]>(env.DB, 'trending'),
   ]);
   const portalStatuses = statusRows.results.map(parse<PortalStatus>);
   return json({ facets, states, examCenters, portalStatuses: portalStatuses.length ? portalStatuses : defaultPortalStatuses(), trending: trending ?? [], kpis: { ...kpis, portalsLive: portalStatuses.filter(p => p.status === 'ok').length } }, 200, publicCache);
  }
  if (request.method === 'POST' && path === '/api/sync') {
   if (!env.SYNC_SECRET || request.headers.get('Authorization') !== `Bearer ${env.SYNC_SECRET}`) return json({ error: 'Unauthorized' }, 401, noStore);
   let body: {jobs?: JobPosting[]; portalStatuses?: PortalStatus[]; trending?: unknown[]};
   try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400, noStore); }
   if (!body || !Array.isArray(body.jobs) || !Array.isArray(body.portalStatuses) || (body.trending !== undefined && !Array.isArray(body.trending)) || body.jobs.some(j => !j || typeof j.id !== 'string' || !j.id || typeof j.status !== 'string' || typeof j.state !== 'string' || typeof j.category !== 'string' || typeof j.lastDate !== 'string' || !Array.isArray(j.qualification) || !Array.isArray(j.examCenters) || typeof j.title !== 'string' || typeof j.organization !== 'string' || typeof j.level !== 'string' || typeof j.postedAt !== 'string' || typeof j.vacancies !== 'number') || body.portalStatuses.some(p => !p || typeof p.id !== 'string' || !p.id)) return json({ error: 'Invalid sync payload' }, 400, noStore);
   const nowDate = new Date();
   const nowIso = nowDate.toISOString();
   const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(nowDate);
   const lastDateTimed = "(instr(last_date, 'T') > 0 OR instr(last_date, ' ') > 0)";
   const lastDateNormalized = "(CASE WHEN upper(last_date) LIKE '%Z' OR instr(substr(last_date, 11), '+') > 0 OR instr(substr(last_date, 12), '-') > 0 THEN last_date ELSE last_date || '+05:30' END)";
   // Start dates with an explicit time must be compared at the exact time (IST-aware
   // via julianday), not by calendar day, so a notice flips to active at its opening.
   const startDateTimed = "(instr(json_extract(data, '$.startDate'), 'T') > 0 OR instr(json_extract(data, '$.startDate'), ' ') > 0)";
   const statusCase = `CASE WHEN last_date != '' AND NOT ${lastDateTimed} AND last_date < ? THEN 'expired' WHEN last_date != '' AND ${lastDateTimed} AND julianday(${lastDateNormalized}) < julianday(?) THEN 'expired' WHEN COALESCE(json_extract(data, '$.startDate'), '') != '' AND ${startDateTimed} AND julianday(json_extract(data, '$.startDate')) > julianday(?) THEN 'upcoming' WHEN COALESCE(json_extract(data, '$.startDate'), '') != '' AND substr(json_extract(data, '$.startDate'), 1, 10) > ? THEN 'upcoming' WHEN last_date = '' THEN 'active' WHEN ${lastDateTimed} AND date(julianday(${lastDateNormalized}) + 330.0 / 1440.0) <= date(?, '+7 days') THEN 'closing_soon' WHEN NOT ${lastDateTimed} AND last_date <= date(?, '+7 days') THEN 'closing_soon' ELSE 'active' END`;
   const statusBindings = [today, nowIso, nowIso, today, today, today, today, nowIso, nowIso, today, today, today];
   const statements = [
    ...body.jobs.map(j => env.DB.prepare('INSERT INTO jobs (id, status, state, category, last_date, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status=excluded.status, state=excluded.state, category=excluded.category, last_date=excluded.last_date, data=excluded.data').bind(j.id, j.status, j.state, j.category, j.lastDate, JSON.stringify(j))),
    env.DB.prepare(`UPDATE jobs SET status = ${statusCase}, data = json_set(data, '$.status', ${statusCase}) WHERE (last_date != '' OR COALESCE(json_extract(data, '$.startDate'), '') != '') AND (status IN ('active', 'closing_soon', 'upcoming', 'expired') OR (status = 'unverified' AND last_date != '' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%syllabus%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%result%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%admit card%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%answer key%' AND LOWER(COALESCE(json_extract(data, '$.title'), '')) NOT LIKE '%score card%'))`).bind(...statusBindings),
    ...body.portalStatuses.map(p => env.DB.prepare(`INSERT INTO portal_statuses (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=json_set(excluded.data,
     '$.lastSyncedAt', CASE WHEN json_extract(excluded.data, '$.status') = 'ok' THEN json_extract(excluded.data, '$.lastSyncedAt') ELSE COALESCE(NULLIF(json_extract(excluded.data, '$.lastSyncedAt'), ''), json_extract(portal_statuses.data, '$.lastSyncedAt')) END,
     '$.fetchedCount', CASE WHEN json_extract(excluded.data, '$.status') = 'ok' THEN json_extract(excluded.data, '$.fetchedCount') ELSE COALESCE(NULLIF(json_extract(excluded.data, '$.fetchedCount'), 0), json_extract(portal_statuses.data, '$.fetchedCount')) END)`).bind(p.id, JSON.stringify(p))),
    ...(body.trending && body.portalStatuses.some(p => p.id === 'free-job-alert-trending' && p.status === 'ok') ? [env.DB.prepare("INSERT INTO meta (key, value) VALUES ('trending', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(body.trending))] : []),
    env.DB.prepare("DELETE FROM portal_statuses WHERE id IN ('sarkari-result','rojgar-result') AND json_extract(data, '$.status') != 'ok'"),
   ];
   for (let offset = 0; offset < statements.length; offset += SYNC_BATCH_SIZE) {
    await env.DB.batch(statements.slice(offset, offset + SYNC_BATCH_SIZE));
   }
   const overview = await computeOverview(env.DB);
   await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('overview', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(overview)).run();
   return json({ jobs: body.jobs.length, portalStatuses: body.portalStatuses.length }, 200, noStore);
  }
  return json({ error: 'Not found' }, 404);
 }
};
