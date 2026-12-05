import { expect, it, vi } from 'vitest'
import { parse } from 'node:querystring'

const state = vi.hoisted(() => ({ jobs: [] as any[], bookmarks: [] as string[], portalStatuses: [] as any[] }))
const handlers = vi.hoisted(() => new Map<string, (...args: any[]) => Promise<void>>())
vi.mock('express', () => {
 const app = { use: vi.fn(), get: (path: string, handler: (...args: any[]) => Promise<void>) => handlers.set(path, handler), post: vi.fn(), put: vi.fn(), delete: vi.fn(), listen: vi.fn() }
 return { default: Object.assign(() => app, { json: () => vi.fn(), static: () => vi.fn() }) }
})
vi.mock('../services/store.js', () => ({ readStore: async () => state, updateStore: vi.fn(async (update: (store: typeof state) => void) => { update(state); return state }) }))
import '../index.js'

it('returns no seed records from empty store endpoints', async () => {
 const json = vi.fn()
 const status = vi.fn(() => ({ json }))
 const res = { json, status }
 const next = vi.fn()
 await handlers.get('/api/jobs')!({ query: {} }, res, next)
 expect(json).toHaveBeenLastCalledWith([])
 await handlers.get('/api/jobs/:id')!({ params: { id: 'upsc-cse-2025' } }, res, next)
 expect(status).toHaveBeenCalledWith(404)
 await handlers.get('/api/meta')!({}, res, next)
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
   await handlers.get('/api/jobs')!({ query: parse(query) }, { json }, next)
   expect(next).not.toHaveBeenCalled()
   expect(json).toHaveBeenCalled()
   expect(spy.mock.lastCall?.[1].categories).toEqual(['SSC', 'UPSC'])
  }
 } finally { spy.mockRestore() }
})


it('enriches and persists article details on first request', async () => {
 const { parseHtmlToJobs } = await import('../services/aggregator.js')
 const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
 state.jobs = [job]
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>01/01/2027</td></tr></table>')))
 try {
  const json = vi.fn(), next = vi.fn()
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, { json }, next)
  expect(next).not.toHaveBeenCalled()
  expect(json.mock.lastCall?.[0].lastDate).toBe('2027-01-01')
  expect(state.jobs[0].importantDates).toHaveLength(1)
  await handlers.get('/api/jobs/:id')!({ params: { id: job.id } }, { json }, next)
  expect(fetch).toHaveBeenCalledTimes(1)
 } finally { state.jobs = []; vi.unstubAllGlobals() }
})
