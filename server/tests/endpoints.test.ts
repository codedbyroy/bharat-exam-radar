import { expect, it, vi } from 'vitest'
import { parse } from 'node:querystring'

const handlers = vi.hoisted(() => new Map<string, (...args: any[]) => Promise<void>>())
vi.mock('express', () => {
 const app = { use: vi.fn(), get: (path: string, handler: (...args: any[]) => Promise<void>) => handlers.set(path, handler), post: vi.fn(), put: vi.fn(), delete: vi.fn(), listen: vi.fn() }
 return { default: Object.assign(() => app, { json: () => vi.fn(), static: () => vi.fn() }) }
})
vi.mock('../services/store.js', () => ({ readStore: async () => ({ jobs: [], bookmarks: [], portalStatuses: [] }), updateStore: vi.fn() }))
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
