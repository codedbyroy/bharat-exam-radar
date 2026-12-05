import { expect, it, vi } from 'vitest'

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
