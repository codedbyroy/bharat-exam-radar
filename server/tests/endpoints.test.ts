import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parse } from 'node:querystring'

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
 const res = { json, set: vi.fn() }
 return { ...res, status: vi.fn(() => res) }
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

it('keeps phase-distinct notices sharing one id as separate records', async () => {
 const { normalizeJobs } = await import('../services/store.js')
 const form = { id: 'same', title: 'SSC CGL Recruitment 2026', status: 'unverified' }
 const result = { id: 'same', title: 'SSC CGL Result 2026', status: 'result' }
 expect(normalizeJobs([form, result] as any)).toHaveLength(2)
 expect(normalizeJobs([result, form] as any)).toHaveLength(2)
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

it('enriches and persists article details on first request', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 state.jobs = [job]
 vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('<table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>01/01/2027</td></tr></table>')))
 try {
  const json = vi.fn(), next = vi.fn()
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, mockResponse(json), next)
  expect(next).not.toHaveBeenCalled()
  expect(json.mock.lastCall?.[0].lastDate).toBe('2027-01-01')
  expect(state.jobs[0].importantDates).toHaveLength(1)
  expect(state.jobs[0].enrichedAt).toBeUndefined()
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, mockResponse(json), next)
  expect(fetch).toHaveBeenCalledTimes(2)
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

it('preserves concurrent store changes during detail extraction', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const [job] = parseHtmlToJobs('<a href="/articles/race">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 state.jobs = [job]
 let resolve!: (response: Response) => void
 vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(r => { resolve = r })))
 try {
  const json=vi.fn(), next=vi.fn()
  const pending=handlers.get('/api/jobs/:id')!({params:{id:job.id}}, mockResponse(json), next)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  state.jobs[0]={...job, title:'Concurrent title', dateModified:'2099-01-01'}
  resolve(new Response('<p>Last Date: 01/01/2027</p>'))
  await pending
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs[0]).toMatchObject({title:'Concurrent title',dateModified:'2099-01-01'})
  expect(json.mock.lastCall?.[0]).toEqual(state.jobs[0])
 } finally { state.jobs=[]; vi.unstubAllGlobals() }
})

it('rejects stale detail extraction when stage-one facts change without a date change', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const [job] = parseHtmlToJobs('<a href="/articles/hash-race">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 job.stageOneHash = 'before'
 state.jobs = [job]
 let resolve!: (response: Response) => void
 vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(r => { resolve = r })))
 try {
  const json=vi.fn(), next=vi.fn()
  const pending=handlers.get('/api/jobs/:id')!({params:{id:job.id}}, mockResponse(json), next)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  state.jobs[0]={...job, title:'Updated stage-one title', stageOneHash:'after'}
  resolve(new Response('<table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>01/01/2027</td></tr></table>'))
  await pending
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs[0]).toMatchObject({title:'Updated stage-one title', stageOneHash:'after'})
  expect(state.jobs[0].enrichedAt).toBeUndefined()
  expect(state.jobs[0].lastDate).toBe(job.lastDate)
  expect(state.jobs[0].importantDates).toEqual(job.importantDates)
  expect(json.mock.lastCall?.[0]).toEqual(state.jobs[0])
 } finally { state.jobs=[]; vi.unstubAllGlobals() }
})

it('persists enriched arrays after separate store reads', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 job.importantDates = [{ label: 'Old', date: '2026-01-01' }] as any
 state.jobs = [job]
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>01/01/2027</td></tr></table>')))
 try {
  const next = vi.fn()
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, mockResponse(), next)
  expect(next).not.toHaveBeenCalled()
  expect(state.jobs[0].importantDates).not.toEqual(job.importantDates)
 } finally { state.jobs = []; vi.unstubAllGlobals() }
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


it('returns the existing job when enrichment throws', async () => {
 const aggregator = await import('../services/aggregator.js')
 const [job] = aggregator.parseHtmlToJobs('<a href="/articles/error">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 state.jobs = [job]
 const error = new Error('upstream failure')
 const spy = vi.spyOn(aggregator, 'enrichJobDetail').mockRejectedValue(error)
 const log = vi.spyOn(console, 'error').mockImplementation(() => {})
 try {
  const json = vi.fn(), next = vi.fn()
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, mockResponse(json), next)
  expect(json).toHaveBeenCalledWith(job)
  expect(next).not.toHaveBeenCalled()
  expect(log).toHaveBeenCalledWith('Job enrichment failed:', error)
 } finally { spy.mockRestore(); log.mockRestore(); state.jobs = [] }
})

it('preserves all 46 seed notices sharing organization homepages and hides expired timed deadlines', async () => {
 const actualStore = await vi.importActual<typeof import('../services/store.js')>('../services/store.js')
 const { seedJobs } = await import('../data/seedJobs.js')
 const { filterJobs } = await import('../services/filterEngine.js')
 const fs = await import('node:fs/promises')
 const path = await import('node:path')
 const os = await import('node:os')
 const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-seed-test-'))
 vi.stubEnv('STORE_PATH', path.join(dir, 'store.json'))
 try {
  const initial = await actualStore.readStore()
  expect(initial.jobs).toHaveLength(seedJobs.length)
  expect(initial.jobs.length).toBe(46)
  expect(initial.jobs.some(j => j.qualification.includes('Post-Graduate'))).toBe(true)
  expect(initial.jobs.some(j => j.title === 'SSC CHSL')).toBe(true)
  expect(initial.jobs.some(j => j.title === 'Junior Engineer')).toBe(true)
  expect(initial.jobs.some(j => j.title === 'NDA Examination')).toBe(true)
  expect(initial.jobs.every(j => j.applyUrl === '')).toBe(true)

  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-08T10:00:00+05:30'))
  const timedExpired = { ...seedJobs[0], id: 'timed-expired', lastDate: '2026-12-08T09:00:00+05:30' }
  const timedOpen = { ...seedJobs[0], id: 'timed-open', lastDate: '2026-12-08T18:00:00+05:30' }
  expect(filterJobs([timedExpired, timedOpen], { hideExpired: true }).map(j => j.id)).toEqual(['timed-open'])
 } finally {
  vi.useRealTimers()
  await fs.rm(dir, { recursive: true, force: true })
 }
})
