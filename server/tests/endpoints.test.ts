import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'node:querystring'
import worker from '../../worker/index.js'
import { upcomingJob } from './fixtures/upcomingJobs.js'
import type { JobPosting, UpcomingItem } from '../types.js'

beforeEach(() => {
  for (const key of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'CEREBRAS_API_KEY', 'OPENROUTER_API_KEY']) vi.stubEnv(key, '');
});
afterEach(() => vi.unstubAllEnvs());

const state = vi.hoisted(() => ({ jobs: [] as any[], bookmarks: [] as string[], portalStatuses: [] as any[] }))
const handlers = vi.hoisted(() => new Map<string, (...args: any[]) => Promise<void>>())
vi.mock('express', () => {
 const app = { use: vi.fn(), get: (path: string, handler: (...args: any[]) => Promise<void>) => handlers.set(path, handler), post: (path: string, handler: (...args: any[]) => Promise<void>) => handlers.set(path, handler), put: vi.fn(), delete: vi.fn(), listen: vi.fn() }
 return { default: Object.assign(() => app, { json: () => vi.fn(), static: () => vi.fn() }) }
})
vi.mock('../services/store.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../services/store.js')>()), readStore: async () => structuredClone(state), updateStore: vi.fn(async (update: (store: typeof state) => void) => { update(state); return state }) }))
import '../index.js'

function mockResponse(json = vi.fn()) {
 return { json, set: vi.fn().mockReturnThis(), status: vi.fn().mockReturnThis() }
}

it('sets no-store on health responses', async () => {
 const res = mockResponse()
 await handlers.get('/api/health')!({}, res)
 expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
})

it('prefers newer source revisions or enrichment timestamps among enriched duplicates', async () => {
 const { normalizeJobs } = await import('../services/store.js')
 const old = {id:'same', title:'old', enrichedAt:'2026-01-01', dateModified:'2026-01-01'}
 const revised = {...old, title:'revised', enrichedAt:'2025-01-01', dateModified:'2026-02-01'}
 expect(normalizeJobs([old, revised] as any)[0].title).toBe('revised')
 expect(normalizeJobs([revised, old] as any)[0].title).toBe('revised')
 const enriched = {...old, title:'enriched', enrichedAt:'2026-03-01', dateModified:undefined}
 expect(normalizeJobs([old, enriched] as any)[0].title).toBe('enriched')
 expect(normalizeJobs([enriched, old] as any)[0].title).toBe('enriched')
})

it('does not retain stale enrichment from an older source revision', async () => {
 const { normalizeJobs } = await import('../services/store.js')
 const old = {id:'same', title:'old', dateModified:'2026-01-01', enrichedAt:'2026-03-01', summary:'stale details'}
 const revised = {id:'same', title:'revised', dateModified:'2026-02-01', summary:''}
 for (const jobs of [[old, revised], [revised, old]]) {
  const [job] = normalizeJobs(jobs as any)
  expect(job).toEqual(revised)
  expect(job.enrichedAt).toBeUndefined()
 }
})

it('returns no seed records from empty store endpoints', async () => {
 const res = mockResponse()
 const { json, status, set } = res
 const next = vi.fn()
 await handlers.get('/api/jobs')!({ query: {} }, res, next)
 expect(json).toHaveBeenLastCalledWith([])
 expect(set).toHaveBeenCalledWith('Cache-Control', 'public, max-age=300')
 set.mockClear()
 await handlers.get('/api/jobs/:id')!({ params: { id: 'upsc-cse-2025' } }, res, next)
 expect(status).toHaveBeenCalledWith(404)
 expect(set).not.toHaveBeenCalled()
 await handlers.get('/api/meta')!({}, res, next)
 expect(set).toHaveBeenCalledWith('Cache-Control', 'public, max-age=300')
 expect(json.mock.lastCall?.[0].states).toEqual([])
 expect(json.mock.lastCall?.[0].facets.category).toEqual({})
 expect(next).not.toHaveBeenCalled()
})

it('returns an exam summary or a JSON 404 from the store', async () => {
 const previousJobs = state.jobs
 state.jobs = [
  { canonicalExamKey: 'ssc cgl', status: 'active' },
  { canonicalExamKey: 'ssc cgl', status: 'result' },
  { canonicalExamKey: 'other' },
  {},
 ]
 try {
  const next = vi.fn()
  const handler = handlers.get('/api/exams/:key')!
  const found = mockResponse()
  await handler({ params: { key: 'ssc cgl' } }, found, next)
  expect(found.status).not.toHaveBeenCalled()
  expect(found.json).toHaveBeenCalledWith({ canonicalExamKey: 'ssc cgl', phaseCount: 2 })
  const missing = mockResponse()
  await handler({ params: { key: 'missing' } }, missing, next)
  expect(missing.status).toHaveBeenCalledWith(404)
  expect(missing.json).toHaveBeenCalledWith({ error: 'Exam group not found' })
  expect(next).not.toHaveBeenCalled()
 } finally { state.jobs = previousJobs }
})

it('accepts repeated and comma-separated category parameters in requests', async () => {
 const filter = await import('../services/filterEngine.js')
 const spy = vi.spyOn(filter, 'filterJobs')
 try {
  for (const query of ['category=SSC&category=UPSC', 'category=SSC,%20UPSC,,', 'targetCategories=SSC&targetCategories=UPSC', 'targetCategories=SSC,%20UPSC']) {
   const json = vi.fn()
   const next = vi.fn()
   await handlers.get('/api/jobs')!({ query: parse(query) }, mockResponse(json), next)
   expect(next).not.toHaveBeenCalled()
   expect(json).toHaveBeenCalled()
   expect(spy.mock.lastCall?.[1].categories).toEqual(['SSC', 'UPSC'])
  }
 } finally { spy.mockRestore() }
})


it('serves a stored Rojgar Result notice without fetching its source', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const [job] = parseHtmlToJobs('<a href="/notice/test">SSC Recruitment 2026</a>', 'Rojgar Result', 'https://rojgarresult.com')
 state.jobs = [job]
 vi.stubGlobal('fetch', vi.fn())
 try {
  const json = vi.fn(), next = vi.fn()
  const res = mockResponse(json)
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, res, next)
  expect(res.set).toHaveBeenCalledWith('Cache-Control', 'public, max-age=300')
  expect(next).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  expect(json).toHaveBeenCalledWith(job)
  expect(state.jobs[0]).toEqual(job)
 } finally { state.jobs = []; vi.unstubAllGlobals() }
})

it('serves the same unenriched snapshot through Express and Worker details', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const { updateStore } = await import('../services/store.js')
 const { default: worker } = await import('../../worker/index')
 const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 state.jobs = [job]
 const writes = vi.mocked(updateStore).mock.calls.length
 const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first: async () => ({ data: JSON.stringify(job) }) })) })), batch: vi.fn() }
 vi.stubGlobal('fetch', vi.fn())
 try {
  const json = vi.fn(), next = vi.fn()
  const res = mockResponse(json)
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, res, next)
  const response = await worker.fetch(new Request(`https://example.com/api/jobs/${job.id}`), { DB: db as never, ASSETS: { fetch: vi.fn() } })
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
  expect(res.set).toHaveBeenCalledWith('Cache-Control', 'public, max-age=300')
  expect(next).not.toHaveBeenCalled()
  expect(job.enrichedAt).toBeUndefined()
  expect(json).toHaveBeenCalledWith(job)
  expect(await response.json()).toEqual(JSON.parse(JSON.stringify(job)))
  expect(fetch).not.toHaveBeenCalled()
  expect(updateStore).toHaveBeenCalledTimes(writes)
  expect(db.batch).not.toHaveBeenCalled()
 } finally { state.jobs = []; vi.unstubAllGlobals() }
})

it('defaults to national jobs and supports hiding expired jobs', async () => {
 const filter = await import('../services/filterEngine.js')
 const spy = vi.spyOn(filter, 'filterJobs')
 try {
  await handlers.get('/api/jobs')!({query:{}}, mockResponse(), vi.fn())
  expect(spy.mock.lastCall?.[1].includeNational).toBe(true)
  await handlers.get('/api/jobs')!({query:{includeNational:'false',hideExpired:'true'}}, mockResponse(), vi.fn())
  expect(spy.mock.lastCall?.[1]).toMatchObject({includeNational:false,hideExpired:true})
  const job = {lastDate:'2000-01-01',status:'active',postedAt:'', state:'',level:'state',category:'',examCenters:[],qualification:[],id:'x'} as any
  expect(filter.filterJobs([job,{...job,id:'r',status:'result'},{...job,id:'a',status:'admit_card'}],{hideExpired:true}).map(j=>j.id)).toEqual(['r','a'])
 } finally { spy.mockRestore() }
})

it('shares overlapping sync and retains existing enriched and missing jobs', async () => {
 const aggregator = await import('../services/aggregator.js')
 let resolve!: (value:any)=>void
 const pending = new Promise<any>(r=>{resolve=r})
 const spy = vi.spyOn(aggregator, 'syncAllPortals').mockReturnValue(pending)
 const old={id:'1',sourceUrl:'https://example.com/1',title:'enriched',enrichedAt:'now'}
 state.jobs=[old,{id:'2',sourceUrl:'https://example.com/2'}]
 try {
  const a=vi.fn(), b=vi.fn(), next=vi.fn()
  const firstResponse = mockResponse(a), secondResponse = mockResponse(b)
  const first=handlers.get('/api/sync')!({}, firstResponse, next)
  const second=handlers.get('/api/sync')!({}, secondResponse, next)
  await vi.waitFor(()=>expect(spy).toHaveBeenCalledTimes(1))
  resolve({jobs:[{...old,title:'fresh',enrichedAt:undefined}],portals:[]})
  await Promise.all([first,second])
  expect(firstResponse.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
  expect(secondResponse.set).toHaveBeenCalledWith('Cache-Control', 'no-store')
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs).toHaveLength(2)
  expect(state.jobs[0].title).toBe('enriched')
  expect(a.mock.calls[0][0]).toEqual(b.mock.calls[0][0])
 } finally { spy.mockRestore(); state.jobs=[] }
})


it('preserves an expired job protected by bookmarkedIds during sync', async () => {
 const aggregator = await import('../services/aggregator.js')
 const stale = {id:'expired', title:'Expired job', organization:'Example', sourceUrl:'https://example.com/expired', lastDate:'2000-01-01', status:'expired'}
 state.jobs = [stale]
 state.bookmarks = []
 const spy = vi.spyOn(aggregator, 'syncAllPortals').mockImplementation(async ids => {
  state.jobs = state.jobs.filter(job => Array.from(ids ?? [], String).includes(job.id))
  return {jobs:state.jobs, portals:[], trending:[]}
 })
 try {
  const json=vi.fn(), next=vi.fn()
  await handlers.get('/api/sync')!({body:{bookmarkedIds:['expired']}}, mockResponse(json), next)
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs).toContainEqual(stale)
 } finally { spy.mockRestore(); state.jobs=[] }
})







it('isolates the default Vitest store and honors STORE_PATH dynamically', async () => {
 const store = await vi.importActual<typeof import('../services/store.js')>('../services/store.js')
 const path = await import('node:path')
 const os = await import('node:os')
 vi.stubEnv('STORE_PATH', '')
 expect(store.storePath()).not.toBe(path.resolve('server/data/store.json'))
 expect(path.dirname(store.storePath())).toBe(os.tmpdir())
 vi.stubEnv('STORE_PATH', path.join(os.tmpdir(), 'custom-store.json'))
 expect(store.storePath()).toBe(path.join(os.tmpdir(), 'custom-store.json'))
})

it('collapses duplicate IDs and canonical URLs while retaining all jobs on read and update', async () => {
 const store = await vi.importActual<typeof import('../services/store.js')>('../services/store.js')
 const fs = await import('node:fs/promises')
 const path = await import('node:path')
 const os = await import('node:os')
 const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-store-test-'))
 const file = path.join(dir, 'store.json')
 vi.stubEnv('STORE_PATH', file)
 const jobs = [
  {id:'a',sourceUrl:'http://example.com/job/',title:'Real job',lastDate:''},
  {id:'b',sourceUrl:'https://example.com/job#details',title:'Real job',enrichedAt:'2026-01-01',lastDate:'2027-01-01'},
  {id:'b',sourceUrl:'https://example.com/other',title:'Real job',organization:'Real organization'},
  {id:'leak',sourceUrl:'https://official.gov.in/trending',title:'Fixture'},
  {id:'leak2',sourceUrl:'https://example.com/fixture',title:'SSC Clerk Recruitment 2099'},
  {id:'leak3',sourceUrl:'https://example.com/fixture2',title:'Unique Trending Recruitment 2027'},
  {id:'legitimate',sourceUrl:'https://example.com/legitimate',title:'Recruitment for 2099 vacancies'},
 ]
 try {
  await fs.writeFile(file, JSON.stringify({jobs,bookmarks:['a','b','a','unrelated'],trending:[{title:'Unique Trending Recruitment 2027',url:'https://example.com'},{title:'Real',url:'https://example.com'}]}))
  expect(store.normalizeJobs(jobs as any)).toHaveLength(5)
  const read = await store.readStore()
  expect(read.jobs).toHaveLength(5)
  expect(read.jobs[0]).toMatchObject({id:'b',enrichedAt:'2026-01-01',lastDate:'2027-01-01',organization:'Real organization'})
  expect(read.jobs[4]).toMatchObject({id:'legitimate',title:'Recruitment for 2099 vacancies'})
  expect(read.bookmarks).toEqual(['b','unrelated'])
  expect(read.trending).toEqual([{title:'Unique Trending Recruitment 2027',url:'https://example.com'},{title:'Real',url:'https://example.com'}])
  const updated = await store.updateStore(s => { s.jobs.push(...jobs as any); s.bookmarks.push('a','b') })
  expect(updated.jobs).toHaveLength(5)
  expect(updated.jobs[4]).toMatchObject({id:'legitimate',title:'Recruitment for 2099 vacancies'})
  expect(updated.bookmarks).toEqual(['b','unrelated'])
  const persisted = JSON.parse(await fs.readFile(file,'utf8'))
  expect(persisted.jobs).toHaveLength(5)
  expect(persisted.jobs[4]).toMatchObject({id:'legitimate',title:'Recruitment for 2099 vacancies'})
  expect(persisted.bookmarks).toEqual(['b','unrelated'])
 } finally { await fs.rm(dir,{recursive:true,force:true}) }
})

it('persists distinct Employment News rows from the same digest with both bookmarks', async () => {
 const store = await vi.importActual<typeof import('../services/store.js')>('../services/store.js')
 const fs = await import('node:fs/promises')
 const path = await import('node:path')
 const dir = await fs.mkdtemp(path.resolve('.radar-store-test-'))
 const file = path.join(dir, 'store.json')
 vi.stubEnv('STORE_PATH', file)
 const digest = 'https://employmentnews.gov.in/newemp/Home.aspx?job_highlight=6'
 const jobs = ['Scientist', 'Engineer'].map(role => upcomingJob(role, {
  title: `ISRO ${role} Recruitment`, officialSourceId: 'official-employment-news',
  sourceUrl: digest, officialSiteUrl: digest, notificationUrl: '',
 }))
 const bookmarks = jobs.map(job => job.id)
 try {
  await fs.writeFile(file, JSON.stringify({ jobs, bookmarks }))
  expect(await store.readStore()).toMatchObject({ jobs, bookmarks })
  await store.updateStore(saved => { saved.jobs.push(...jobs) })
  expect(JSON.parse(await fs.readFile(file, 'utf8'))).toMatchObject({ jobs, bookmarks })
  expect(await store.readStore()).toMatchObject({ jobs, bookmarks })
 } finally { await fs.rm(dir, { recursive: true, force: true }) }
})

it('normalizes duplicate IDs and canonical URLs after sync', async () => {
 const aggregator = await import('../services/aggregator.js')
 const store = await import('../services/store.js')
 const actual = await vi.importActual<typeof import('../services/store.js')>('../services/store.js')
 const fs = await import('node:fs/promises')
 const path = await import('node:path')
 const os = await import('node:os')
 const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-sync-test-'))
 vi.stubEnv('STORE_PATH', path.join(dir, 'store.json'))
 await fs.writeFile(path.join(dir, 'store.json'), JSON.stringify({jobs:[],bookmarks:[]}))
 const spy = vi.spyOn(aggregator, 'syncAllPortals').mockResolvedValue({jobs:[],portals:[],trending:[]})
 const jobs=[{id:'same',sourceUrl:'http://example.com/job/',title:'Job'}, {id:'same',sourceUrl:'https://example.com/other',title:'Job',enrichedAt:'now'}, {id:'other',sourceUrl:'https://example.com/job#section',title:'Job'}]
 vi.mocked(store.updateStore).mockImplementationOnce(update => actual.updateStore(s => { s.jobs.push(...jobs as any); s.bookmarks.push('other'); update(s) }))
 try {
  const json=vi.fn(), next=vi.fn()
  await handlers.get('/api/sync')!({}, mockResponse(json), next)
  expect(next).not.toHaveBeenCalled()
  expect(json.mock.lastCall?.[0].jobs).toHaveLength(1)
  expect(json.mock.lastCall?.[0].jobs[0]).toMatchObject({id:'same',enrichedAt:'now'})
  expect((await actual.readStore()).bookmarks).toEqual(['same'])
 } finally { spy.mockRestore(); await fs.rm(dir,{recursive:true,force:true}) }
})


it('fallback sync keeps fresh stage-one fields and enriched details', async () => {
 const actual = await vi.importActual<typeof import('../services/aggregator.js')>('../services/aggregator.js')
 const [base] = actual.parseHtmlToJobs('<a href="/articles/fallback">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 const old = {...base,id:'fallback',sourceUrl:'https://example.com/fallback',title:'Job',lastDate:'2027-01-01',vacancies:10,enrichedAt:'2026-01-01',summary:'Details'}
 const fresh = {...old,lastDate:'2028-01-01',vacancies:20,enrichedAt:undefined,summary:''}
 state.jobs = [old]
 vi.resetModules()
 vi.doMock('../services/aggregator.js', () => ({...actual,syncAllPortals:undefined,syncJobs:async () => [fresh]}))
 try {
  await import('../index.js')
  const json=vi.fn(), next=vi.fn()
  await handlers.get('/api/sync')!({}, mockResponse(json), next)
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs[0]).toMatchObject({lastDate:'2028-01-01',vacancies:20,summary:'Details'})
 } finally { vi.doUnmock('../services/aggregator.js'); state.jobs=[] }
})

it('collects bookmarks from overlapping sync callers', async () => {
 const aggregator = await import('../services/aggregator.js')
 let release!: () => void
 const pending = new Promise<void>(r => { release = r })
 const protectedIds = new Set<string>()
 const spy = vi.spyOn(aggregator, 'syncAllPortals').mockImplementation(async ids => { for (const id of ids ?? []) protectedIds.add(String(id)); await pending; state.jobs = state.jobs.filter(job => protectedIds.has(job.id)); return {jobs:state.jobs, portals:[], trending:[]} })
 state.jobs = [{id:'first'}, {id:'second'}, {id:'unprotected'}]
 try {
  const next = vi.fn()
  const first = handlers.get('/api/sync')!({body:{bookmarkedIds:['first']}}, mockResponse(), next)
  await vi.waitFor(() => expect(spy).toHaveBeenCalled())
  const second = handlers.get('/api/sync')!({body:{protectedBookmarkIds:['second']}}, mockResponse(), next)
  release(); await Promise.all([first, second])
  expect(state.jobs.map(job => job.id)).toEqual(['first', 'second'])
  expect(next).not.toHaveBeenCalled()
 } finally { spy.mockRestore(); state.jobs=[] }
})


it('starts a fresh sync for bookmarks arriving during endpoint store update', async () => {
 const aggregator = await import('../services/aggregator.js')
 const store = await import('../services/store.js')
 let release!: () => void
 let entered!: () => void
 const blocked = new Promise<void>(r => { release = r })
 const updating = new Promise<void>(r => { entered = r })
 const sync = vi.spyOn(aggregator, 'syncAllPortals').mockImplementation(async () => ({jobs:state.jobs, portals:[], trending:[]}))
 vi.mocked(store.updateStore).mockImplementationOnce(async update => { entered(); await blocked; update(state); return state as any })
 try {
  const next = vi.fn()
  const first = handlers.get('/api/sync')!({}, mockResponse(), next)
  await updating
  const second = handlers.get('/api/sync')!({body:{bookmarkedIds:['expired']}}, mockResponse(), next)
  release()
  await Promise.all([first, second])
  expect(sync).toHaveBeenCalledTimes(2)
  expect(sync.mock.calls[1][0]).toEqual(new Set(['expired']))
  expect(next).not.toHaveBeenCalled()
 } finally { release(); sync.mockRestore() }
})

it('starts a fresh protected sync after an endpoint store update fails', async () => {
 const aggregator = await import('../services/aggregator.js')
 const store = await import('../services/store.js')
 const expired = {id:'expired'}
 state.jobs = [expired]
 let release!: () => void, entered!: () => void
 const blocked = new Promise<void>(r => { release = r })
 const updating = new Promise<void>(r => { entered = r })
 const error = new Error('store update failed')
 const sync = vi.spyOn(aggregator, 'syncAllPortals').mockImplementation(async ids => {
  if (sync.mock.calls.length > 1) state.jobs = state.jobs.filter(job => ids?.has(job.id))
  return {jobs:state.jobs, portals:[], trending:[]}
 })
 vi.mocked(store.updateStore).mockImplementationOnce(async () => { entered(); await blocked; throw error })
 try {
  const firstNext = vi.fn(), secondNext = vi.fn(), json = vi.fn()
  const first = handlers.get('/api/sync')!({}, mockResponse(), firstNext)
  await updating
  const second = handlers.get('/api/sync')!({body:{bookmarkedIds:['expired']}}, mockResponse(json), secondNext)
  release()
  await Promise.all([first, second])
  expect(firstNext).toHaveBeenCalledWith(error)
  expect(secondNext).not.toHaveBeenCalled()
  expect(sync).toHaveBeenCalledTimes(2)
  expect(sync.mock.calls[1][0]).toEqual(new Set(['expired']))
  expect(json.mock.lastCall?.[0].jobs).toContainEqual(expired)
 } finally { release(); sync.mockRestore(); state.jobs = [] }
})

it('restores a pruned job bookmarked during the endpoint store update', async () => {
 vi.resetModules()
 await import('../index.js')
 const aggregator = await import('../services/aggregator.js')
 const store = await import('../services/store.js')
 const [base] = aggregator.parseHtmlToJobs('<a href="/articles/expired">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 const expired = {...base, id:'late-bookmark', sourceUrl:'https://example.com/expired', lastDate:'2020-01-01'}
 state.jobs = [expired]
 state.bookmarks = []
 let release!: () => void, entered!: () => void
 const blocked = new Promise<void>(r => { release = r })
 const updating = new Promise<void>(r => { entered = r })
 let updates = 0
 vi.mocked(store.updateStore).mockImplementation(async update => {
  if (++updates === 3) { entered(); await blocked }
  update(state as any)
  return state as any
 })
 vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
 try {
  const next = vi.fn(), json = vi.fn()
  const first = handlers.get('/api/sync')!({}, mockResponse(), next)
  await updating
  expect(state.jobs).toEqual([])
  const second = handlers.get('/api/sync')!({body:{bookmarkedIds:[expired.id]}}, mockResponse(json), next)
  release()
  await Promise.all([first, second])
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs).toEqual(expect.arrayContaining([expect.objectContaining({id:expired.id})]))
  expect(json.mock.lastCall?.[0].jobs).toEqual(expect.arrayContaining([expect.objectContaining({id:expired.id})]))
 } finally {
  release(); state.jobs = []; state.bookmarks = []; vi.unstubAllGlobals()
  vi.mocked(store.updateStore).mockImplementation(async update => { update(state as any); return state as any })
 }
})

describe('GET /api/upcoming in Express and the Worker', () => {
  const confirmed = upcomingJob('published-cse', { expectedMonth: '2027-04' })
  const monthOnly = upcomingJob('month-only', { startDate: '', lastDate: '', expectedMonth: '2027-02' })
  const firstAfterDefault = upcomingJob('march', { startDate: '2027-03-01', lastDate: '' })
  const lastInAnnual = upcomingJob('november', { startDate: '2027-11-30', lastDate: '' })
  const calendarCse = {
    id: 'upsc-cse', title: 'UPSC CSE', category: 'UPSC', kind: 'calendar', status: 'tentative',
    expectedMonth: '2027-01', expectedVacancies: null, roadmapSlug: 'upsc-cse',
  } satisfies UpcomingItem

  beforeEach(() => {
    vi.useFakeTimers()
    // Already December 1 in India.
    vi.setSystemTime(new Date('2026-11-30T18:45:00Z'))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected network request')))
    state.jobs = [
      lastInAnnual, monthOnly, confirmed, firstAfterDefault,
      upcomingJob('past', { startDate: '2026-11-30', lastDate: '' }),
      upcomingJob('opens-today', { startDate: '2026-12-01', lastDate: '' }),
      upcomingJob('closed', { lastDate: '2026-11-30' }),
      upcomingJob('sample', { isSample: true }),
      upcomingJob('active', { status: 'active' }),
      upcomingJob('undated', { startDate: '', lastDate: '', expectedMonth: '2027-13' }),
      upcomingJob('outside-annual', { startDate: '2027-12-01', lastDate: '' }),
    ]
  })

  afterEach(() => {
    state.jobs = []
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function request(query = '') {
    const path = '/api/upcoming' + query
    const res = mockResponse()
    const next = vi.fn()
    await handlers.get('/api/upcoming')!({ originalUrl: path }, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.json).toHaveBeenCalledTimes(1)

    const all = vi.fn(async () => ({
      results: state.jobs.filter((job: JobPosting) => job.status === 'upcoming')
        .map(job => ({ data: JSON.stringify(job) })),
    }))
    const prepare = vi.fn().mockReturnValue({ all })
    const assets = vi.fn()
    const response = await worker.fetch(new Request('https://example.test' + path), {
      DB: { prepare, batch: vi.fn() }, ASSETS: { fetch: assets },
    })
    const result = {
      status: response.status, body: await response.json(), cache: response.headers.get('Cache-Control'),
    }
    expect(result).toEqual({
      status: res.status.mock.lastCall?.[0] ?? 200,
      body: res.json.mock.lastCall?.[0],
      cache: res.set.mock.lastCall?.[1],
    })
    expect(assets).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    return { ...result, prepare }
  }

  it('handles numeric stored dates and requires IBPS identity for generic banking titles', async () => {
    const banking = { category: 'Banking', title: 'Probationary Officers', startDate: 20270102 as unknown as string,
      lastDate: '', expectedMonth: '2027-01' } as const
    state.jobs = [
      upcomingJob('sbi-po', { ...banking, title: 'SBI Probationary Officers', organization: 'SBI', officialSourceId: 'official-ibps' }),
      upcomingJob('ibps-job', { ...banking, organization: 'Institute of Banking Personnel Selection' }),
    ]
    const { body } = await request()
    const jobs = body.items.filter((item: UpcomingItem) => item.kind === 'job')
    expect(jobs.map(({ id, roadmapSlug }: UpcomingItem) => [id, roadmapSlug])).toEqual([
      ['ibps-job', 'ibps-po'], ['sbi-po', undefined],
    ])
  })

  it.each(['', '?view=next3months'])('returns December through February and distinguishes item types (%s)', async query => {
    const { status, body, cache, prepare } = await request(query)
    const cse = { ...confirmed, status: 'upcoming', kind: 'job', expectedMonth: '2027-01', roadmapSlug: 'upsc-cse' } satisfies UpcomingItem
    expect(status).toBe(200)
    expect(cache).toBe('public, max-age=300')
    expect(prepare).toHaveBeenCalledWith("SELECT data FROM jobs WHERE status = 'upcoming'")
    expect(body).toEqual({
      view: 'next3months',
      items: [
        { id: 'cds', title: 'CDS', category: 'Defence', status: 'tentative', expectedVacancies: null,
          kind: 'calendar', expectedMonth: '2026-12', roadmapSlug: 'custom:defence:cds' },
        { id: 'nda', title: 'NDA', category: 'Defence', status: 'tentative', expectedVacancies: null,
          kind: 'calendar', expectedMonth: '2026-12', roadmapSlug: 'custom:defence:nda' },
        calendarCse,
        cse,
        { ...monthOnly, kind: 'job', roadmapSlug: 'upsc-cse' },
      ],
    })
  })

  it('returns twelve calendar months across the year boundary', async () => {
    const { status, body, cache } = await request('?view=annual')
    expect(status).toBe(200)
    expect(cache).toBe('public, max-age=300')
    const { view, items } = body as { view: string; items: UpcomingItem[] }
    expect(view).toBe('annual')
    expect(items.filter(item => item.kind === 'job').map(({ id, expectedMonth }) => [id, expectedMonth])).toEqual([
      ['published-cse', '2027-01'], ['month-only', '2027-02'], ['march', '2027-03'], ['november', '2027-11'],
    ])
    expect(items.filter(item => item.kind === 'calendar').map(item => item.id)).toEqual([
      'cds', 'nda', 'upsc-cse', 'ssc-cgl', 'ssc-chsl', 'uppsc', 'ssc-mts', 'ibps-po',
      'ibps-clerk', 'bpsc', 'ctet', 'rrb-ntpc',
    ])
  })

  it('serves only tentative calendar estimates when the jobs store is empty', async () => {
    state.jobs = []
    const { status, body } = await request()
    expect(status).toBe(200)
    const { view, items } = body as { view: string; items: UpcomingItem[] }
    expect(view).toBe('next3months')
    expect(items.map(({ id, kind, status }) => [id, kind, status])).toEqual([
      ['cds', 'calendar', 'tentative'], ['nda', 'calendar', 'tentative'], ['upsc-cse', 'calendar', 'tentative'],
    ])
  })

  it.each(['?view=weekly', '?view=', '?view=annual&view=next3months', '?view%5B0%5D=annual'])(
    'rejects invalid parameters without querying D1 (%s)', async query => {
      const { status, body, cache, prepare } = await request(query)
      expect(status).toBe(400)
      expect(body).toEqual({ error: 'view must be next3months or annual' })
      expect(cache).toBe('no-store')
      expect(prepare).not.toHaveBeenCalled()
    },
  )
})
