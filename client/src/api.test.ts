import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from './api'
import { emptyProfile } from './types'

const values = new Map<string, string>()
const storage = { get length() { return values.size }, key: (index: number) => [...values.keys()][index] ?? null, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) }
beforeEach(() => { values.clear(); vi.stubGlobal('localStorage', storage); vi.stubGlobal('navigator', { locks: { request: (_name: string, action: () => unknown) => Promise.resolve().then(action) } }) })
afterEach(() => vi.unstubAllGlobals())

it('allows 75 seconds for job detail enrichment', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'job-1' }) }))
  try {
    await api.jobDetail('job-1')
    expect(timeout).toHaveBeenCalledWith(75000)
  } finally {
    timeout.mockRestore()
  }
})

it('reads existing bookmarks when locks and IndexedDB are unavailable', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ['server'] }))
  values.set('bharat-exam-radar:bookmarks', '["existing"]')
  expect(await api.bookmarks()).toEqual(['server', 'existing'])
  expect(values.get('bharat-exam-radar:bookmarks:migrated')).toBe('1')
})

it('persists fallback migration and preserves concurrent per-ID operations', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ['server/1', 'removed', 'concurrent'] }))
  const base = 'bharat-exam-radar:bookmarks'
  const concurrent = JSON.stringify({ id: 'concurrent', saved: true, job: { id: 'concurrent', title: 'Other tab' } })
  const removed = JSON.stringify({ id: 'removed', saved: false, clearedLegacy: true })
  const writes: string[] = []
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem: (key: string, value: string) => {
    writes.push(key)
    if (key === base + ':seed:server%2F1') {
      values.set(base + ':op:concurrent', concurrent)
      values.set(base + ':op:removed', removed)
    }
    storage.setItem(key, value)
  } })
  expect(await api.bookmarks()).toEqual(['server/1', 'concurrent'])
  expect(values.get(base + ':op:concurrent')).toBe(concurrent)
  expect(values.get(base + ':op:removed')).toBe(removed)
  expect(writes.some(key => key.startsWith(base + ':op:'))).toBe(false)
  expect(JSON.parse(values.get(base + ':seed:server%2F1')!)).toBe('server/1')
  expect(JSON.parse(values.get(base + ':seed:removed')!)).toBe('removed')
  expect(api.localBookmarks()).toEqual(['server/1', 'concurrent'])
  const job = { id: 'server/1', title: 'Server', organization: 'Board', category: 'SSC' }
  await api.mergeSavedJobs([job])
  vi.resetModules()
  const reloaded = (await import('./api')).api
  expect(await reloaded.bookmarks()).toEqual(expect.arrayContaining(['server/1', 'concurrent']))
  expect(reloaded.localBookmarks()).not.toContain('removed')
  expect(await reloaded.savedJobs()).toContainEqual(job)
})

it('does not restore a concurrently removed bookmark during snapshot refresh', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  const base = 'bharat-exam-radar:bookmarks'
  const job = { id: 'race', title: 'Old', organization: 'Board', category: 'SSC' }
  await api.saveBookmark(job.id, job)
  const writes: string[] = []
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem: (key: string, value: string) => {
    writes.push(key)
    if (key === base + ':jobs:item:race') values.set(base + ':op:race', JSON.stringify({ id: 'race', saved: false, clearedLegacy: true }))
    storage.setItem(key, value)
  } })
  await api.mergeSavedJobs([{ ...job, title: 'Fresh' }])
  expect(writes).not.toContain(base + ':op:race')
  expect(JSON.parse(values.get(base + ':op:race')!)).toEqual({ id: 'race', saved: false, clearedLegacy: true })
  expect(await api.savedJobs()).toEqual([])
})

it('preserves legacy snapshots after fallback migration and reload', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }))
  const saved = { id: 'legacy', title: 'Saved' }
  values.set('bharat-exam-radar:bookmarks', JSON.stringify([saved.id]))
  values.set('bharat-exam-radar:bookmarks:jobs', JSON.stringify({ legacy: saved }))
  await api.bookmarks()
  expect(await api.savedJobs()).toEqual([saved])
  vi.resetModules()
  const reloaded = (await import('./api')).api
  expect(await reloaded.savedJobs()).toEqual([saved])
})

it('reads saved snapshots when locks and IndexedDB are unavailable', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  const saved = { id: 1, title: 'Saved' }
  const removed = { id: 2, title: 'Removed' }
  values.set('bharat-exam-radar:bookmarks', JSON.stringify([1]))
  values.set('bharat-exam-radar:bookmarks:jobs', JSON.stringify({ 1: saved, 2: removed }))
  expect(await api.savedJobs()).toEqual([saved])
})

it('preserves per-ID snapshots across stale fallback bookmark writes', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  const first = { id: 'first', title: 'First', organization: 'Board', category: 'SSC' }
  const second = { ...first, id: 'second', title: 'Second' }
  await api.saveBookmark(first.id, first)
  values.set('bharat-exam-radar:bookmarks', '[]')
  await api.saveBookmark(second.id, second)
  expect(await api.savedJobs()).toEqual([first, second])
  await api.removeBookmark(first.id)
  expect(values.has('bharat-exam-radar:bookmarks:jobs:item:first')).toBe(false)
  expect(await api.savedJobs()).toEqual([second])
})

it('hydrates a legacy snapshot without losing newer enrichment', async () => {
  const saved = { id: 'legacy', title: 'Enriched', organization: 'Board', category: 'SSC', enrichedAt: '2025-01-03T00:00:00Z' }
  values.set('bharat-exam-radar:bookmarks', JSON.stringify([saved.id]))
  values.set('bharat-exam-radar:bookmarks:jobs', JSON.stringify({ legacy: saved }))
  await api.mergeSavedJobs([{ ...saved, title: 'Listing', enrichedAt: undefined }])
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks:jobs:item:legacy')!)).toEqual(saved)
  expect(await api.savedJobs()).toEqual([saved])
})

it('removes legacy snapshots before a bookmark is saved again', async () => {
  const old = { id: 'legacy', title: 'Old', organization: 'Board', category: 'SSC', enrichedAt: '2025-01-03T00:00:00Z' }
  const fresh = { ...old, title: 'Fresh', enrichedAt: undefined }
  const other = { ...old, id: 'other' }
  values.set('bharat-exam-radar:bookmarks', '["legacy","other"]')
  values.set('bharat-exam-radar:bookmarks:jobs', JSON.stringify({ legacy: old, other }))
  await api.removeBookmark('legacy')
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks:jobs')!)).toEqual({ other })
  await api.saveBookmark('legacy', fresh)
  expect(await api.savedJobs()).toContainEqual(fresh)
  await api.removeBookmark('other')
  expect(values.has('bharat-exam-radar:bookmarks:jobs')).toBe(false)
})

it('restores legacy snapshots if removing an item fails', async () => {
  values.set('bharat-exam-radar:bookmarks', '["legacy"]')
  values.set('bharat-exam-radar:bookmarks:jobs', '{"legacy":{"id":"legacy"}}')
  const before = new Map(values)
  let fail = true
  vi.stubGlobal('localStorage', { ...storage, removeItem: (key: string) => {
    if (key.endsWith(':jobs:item:legacy') && fail) { fail = false; throw new Error('remove failed') }
    storage.removeItem(key)
  } })
  await expect(api.removeBookmark('legacy')).rejects.toThrow('remove failed')
  expect(values).toEqual(before)
})

it('preserves disjoint fallback operations after a concurrent stale array write', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  values.set('bharat-exam-radar:bookmarks', '["old"]')
  await Promise.all([api.saveBookmark('first'), api.saveBookmark('second'), api.removeBookmark('old')])
  values.set('bharat-exam-radar:bookmarks', '["old","first"]')
  expect(api.localBookmarks()).toEqual(['first', 'second'])
  expect(await api.bookmarks()).toEqual(['first', 'second'])
  await api.removeBookmark('first')
  expect(api.localBookmarks()).toEqual(['second'])
})

it('preserves per-ID snapshots across concurrent fallback saves', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  const first = { id: 'first/1', title: 'First', organization: 'Board', category: 'SSC' }
  const second = { id: 'second', title: 'Second', organization: 'Board', category: 'SSC' }
  await Promise.all([api.saveBookmark(first.id, first), api.saveBookmark(second.id, second)])
  values.set('bharat-exam-radar:bookmarks', JSON.stringify([first.id]))
  expect(await api.savedJobs()).toEqual([first, second])
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks:op:first%2F1')!).job).toEqual(first)
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks:op:second')!).job).toEqual(second)
  await api.removeBookmark(first.id)
  expect(values.has('bharat-exam-radar:bookmarks:jobs:item:first%2F1')).toBe(false)
  expect(await api.savedJobs()).toEqual([second])
})

it('keeps fallback changes atomic per ID and never writes shared keys', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  const base = 'bharat-exam-radar:bookmarks'
  const old = { id: 'old', title: 'Old', organization: 'Board', category: 'SSC', enrichedAt: '2025-01-03T00:00:00Z' }
  const other = { ...old, id: 'other' }
  values.set(base, '["old","other"]')
  values.set(base + ':pending', '{"pending":{"id":"pending","saved":true}}')
  values.set(base + ':jobs', JSON.stringify({ old, other }))
  values.set(base + ':jobs:item:old', JSON.stringify(old))
  const shared = [base, base + ':pending', base + ':jobs'].map(key => values.get(key))
  const writes: string[] = []
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem: (key: string, value: string) => { writes.push(key); storage.setItem(key, value) } })
  await Promise.all([api.removeBookmark('old'), api.saveBookmark('first', { ...other, id: 'first' }), api.saveBookmark('second', { ...other, id: 'second' })])
  await api.saveBookmark('old')
  expect(await api.savedJobs()).not.toContainEqual(old)
  const fresh = { ...old, title: 'Fresh', enrichedAt: undefined }
  await api.saveBookmark('old', fresh)
  await api.saveBookmark('old')
  expect(await api.savedJobs()).toContainEqual(fresh)
  await api.mergeSavedJobs([{ ...other, id: 'first', title: 'Listing', enrichedAt: undefined }])
  expect(writes.every(key => key.startsWith(base + ':op:') || key.startsWith(base + ':jobs:item:'))).toBe(true)
  expect([base, base + ':pending', base + ':jobs'].map(key => values.get(key))).toEqual(shared)
  expect(JSON.parse(values.get(base + ':op:old')!)).toEqual({ id: 'old', saved: true, job: fresh, clearedLegacy: true })
  expect(api.localBookmarks()).toEqual(expect.arrayContaining(['first', 'second', 'old']))
})

it('preserves fallback writes from independent tabs during interleaving', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  vi.resetModules()
  const tab1 = (await import('./api')).api
  vi.resetModules()
  const tab2 = (await import('./api')).api
  const first = { id: 'first', title: 'First', organization: 'Board', category: 'SSC' }
  const second = { ...first, id: 'second' }
  let secondWrite: Promise<void> | undefined
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem: (key: string, value: string) => {
    if (key.endsWith(':op:first')) secondWrite = tab2.saveBookmark('second', second)
    storage.setItem(key, value)
  } })
  await tab1.saveBookmark('first', first)
  await secondWrite
  expect(await tab2.savedJobs()).toEqual(expect.arrayContaining([first, second]))
  expect(values.has('bharat-exam-radar:bookmarks')).toBe(false)
})

it('continues fallback mutations after a storage error', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('indexedDB', undefined)
  let fail = true
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem: (key: string, value: string) => {
    if (fail) { fail = false; throw new Error('write failed') }
    storage.setItem(key, value)
  } })
  await expect(api.saveBookmark('failed')).rejects.toThrow('write failed')
  await expect(api.saveBookmark('saved')).resolves.toBeUndefined()
  expect(api.localBookmarks()).toContain('saved')
})

it.each(['open throws', 'open fails', 'transaction fails', 'transaction aborts'])('rejects bookmark writes when IndexedDB is %s', async condition => {
  vi.stubGlobal('navigator', {})
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['existing']))
  const before = new Map(values)
  if (condition === 'unavailable') vi.stubGlobal('indexedDB', undefined)
  else if (condition === 'open throws') vi.stubGlobal('indexedDB', { open: () => { throw new Error('open failed') } })
  else if (condition === 'open fails') vi.stubGlobal('indexedDB', { open: () => {
    const request = { onerror: () => {}, error: new Error('open failed') }
    queueMicrotask(() => request.onerror())
    return request
  } })
  else vi.stubGlobal('indexedDB', { open: () => {
    const tx = { onerror: () => {}, onabort: () => {}, objectStore: () => ({ get: () => ({}) }) }
    const request = { result: { transaction: () => {
      queueMicrotask(() => condition === 'transaction fails' ? tx.onerror() : tx.onabort())
      return tx
    }, close: () => {} }, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  } })
  await expect(api.saveBookmark('new')).rejects.toThrow(/cannot be safely serialized/)
  await expect(api.removeBookmark('existing')).rejects.toThrow(/cannot be safely serialized/)
  expect(values).toEqual(before)
})

it.each(['open fails', 'transaction aborts'])('rejects without storage writes when IndexedDB %s', async condition => {
  vi.stubGlobal('navigator', {})
  const jobs = [{ id: 'existing', title: 'Listing', organization: 'Board', category: 'SSC' }]
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['existing']))
  const before = new Map(values)
  const setItem = vi.fn(storage.setItem)
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem })
  if (condition === 'open fails') vi.stubGlobal('indexedDB', { open: () => {
    const request = { onerror: () => {}, error: new Error('open failed') }
    queueMicrotask(() => request.onerror())
    return request
  } })
  else vi.stubGlobal('indexedDB', { open: () => {
    const tx = { onabort: () => {}, objectStore: () => ({ get: () => ({}) }) }
    const request = { result: { transaction: () => { queueMicrotask(() => tx.onabort()); return tx }, close: () => {} }, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  } })
  await expect(api.mergeSavedJobs(jobs)).rejects.toThrow()
  expect(setItem).not.toHaveBeenCalled()
  expect(values).toEqual(before)
})

it.each(['error', 'abort'])('rejects when transaction %s follows the action', async event => {
  vi.stubGlobal('navigator', {})
  values.set('bharat-exam-radar:bookmarks', '["existing"]')
  values.set('bharat-exam-radar:bookmarks:jobs', '{"existing":{"id":"existing"}}')
  values.set('bharat-exam-radar:bookmarks:migrated', '0')
  values.set('bharat-exam-radar:bookmarks:op:new', '{"id":"new","saved":false}')
  values.set('bharat-exam-radar:bookmarks:jobs:item:other', '{"id":"other"}')
  const before = new Map(values)
  let created = false
  vi.stubGlobal('localStorage', { ...storage, get length() { return values.size }, setItem: (key: string, value: string) => {
    storage.setItem(key, value)
    if (key === 'bharat-exam-radar:bookmarks:op:new' && !created) {
      created = true
      values.set('bharat-exam-radar:bookmarks:op:created', '{"id":"created","saved":true}')
    }
  } })
  vi.stubGlobal('indexedDB', { open: () => {
    const get = { onsuccess: () => {} }
    const tx = { onerror: () => {}, onabort: () => {}, error: null, objectStore: () => ({ get: () => get }) }
    const request = { result: { transaction: () => {
      queueMicrotask(() => { get.onsuccess(); event === 'error' ? tx.onerror() : tx.onabort() })
      return tx
    }, close: () => {} }, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  } })
  await expect(api.saveBookmark('new', { id: 'new', title: 'New', organization: 'Board', category: 'SSC' })).rejects.toThrow(/cannot be safely serialized/)
  expect(values).toEqual(before)
})

it('migrates server data once and reads persisted values', async () => {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith('/bookmarks') ? ['job-1'] : { homeState: 'Bihar', preferredCenters: ['Patna'], targetCategories: ['SSC'], age: 25, qualification: 'Graduate' } }))
  vi.stubGlobal('fetch', fetchMock)
  expect(await Promise.all([api.bookmarks(), api.bookmarks()])).toEqual([['job-1'], ['job-1']])
  const profile = { homeState: 'Bihar', preferredCenters: ['Patna'], targetExams: ['SSC'], age: 25, qualification: 'Graduate', reservation: 'General' }
  expect(await api.profile()).toEqual(profile)
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual(['job-1'])
  expect(JSON.parse(values.get('bharat-exam-radar:profile')!)).toEqual(profile)
  await api.bookmarks(); await api.profile()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it.each([404, 405, 501])('persists defaults for unsupported endpoints (%s)', async status => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, status, statusText: 'Unsupported' })
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.bookmarks()).toEqual([])
  expect(await api.profile()).toBeNull()
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual([])
  expect(JSON.parse(values.get('bharat-exam-radar:profile')!)).toBeNull()
  await api.bookmarks(); await api.profile()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it.each(['network', 'server', 'timeout'])('retries both migrations after %s failure', async failure => {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => {
    if (fetchMock.mock.calls.length <= 2) {
      if (failure === 'server') return { ok: false, status: 503, statusText: 'Unavailable' }
      throw new Error(failure)
    }
    return { ok: true, json: async () => url.endsWith('/bookmarks') ? ['job-1'] : { homeState: 'Bihar', preferredCenters: [], targetCategories: [] } }
  })
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.bookmarks()).toEqual([])
  expect(await api.profile()).toBeNull()
  expect(values.size).toBe(0)
  expect(await api.bookmarks()).toEqual(['job-1'])
  expect(await api.profile()).toMatchObject({ homeState: 'Bihar' })
  expect(values.size).toBe(3)
})

it.each([{ status: 200, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }) }, { status: 204 }])('persists defaults for HTML or empty responses', async response => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, ...response })
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.bookmarks()).toEqual([])
  expect(await api.profile()).toBeNull()
  expect(values.size).toBe(3)
  await api.bookmarks(); expect(await api.profile()).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('bypasses the HTTP cache for repeated listings requests', async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
  vi.stubGlobal('fetch', fetchMock)
  await api.jobs({ categories: ['SSC'] }); await api.jobs({ categories: ['SSC'] })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  for (const [url, options] of fetchMock.mock.calls) {
    expect(url).toBe('/api/jobs?category=SSC')
    expect(options.cache).toBe('no-store')
  }
})

it('returns merged jobs when saving snapshots exceeds storage quota', async () => {
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['job-1']))
  const job = { id: 'job-1', title: 'Saved', organization: 'Board', category: 'SSC', level: 'national' }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [job] }))
  vi.stubGlobal('localStorage', { ...storage, setItem: vi.fn(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError') }) })
  expect(await api.mergeSavedJobs(await api.jobs())).toMatchObject([{ id: 'job-1', title: 'Saved', level: 'National' }])
})

it('waits for the bookmark lock before reading and writing snapshots', async () => {
  let release!: () => void
  let requested!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const lockRequested = new Promise<void>(resolve => { requested = resolve })
  const request = vi.fn((name: string, callback: () => unknown) => {
    expect(name).toBe('bharat_exam_radar_bookmarks')
    requested()
    return gate.then(callback)
  })
  const getItem = vi.fn(storage.getItem)
  vi.stubGlobal('navigator', { locks: { request } })
  vi.stubGlobal('localStorage', { ...storage, getItem })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ id: 'job-1', title: 'Fresh', level: 'national' }] }))
  const jobs = api.mergeSavedJobs(await api.jobs())
  await lockRequested
  expect(getItem).not.toHaveBeenCalled()
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['job-1']))
  release()
  expect(await jobs).toMatchObject([{ id: 'job-1', title: 'Fresh', level: 'National' }])
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks:jobs:item:job-1')!)).toMatchObject({ title: 'Fresh' })
})

it.each(['saveBookmark', 'removeBookmark', 'saveProfile'] as const)('rejects %s when its primary storage write fails', async mutation => {
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['job-1']))
  const error = new DOMException('Quota exceeded', 'QuotaExceededError')
  vi.stubGlobal('localStorage', { ...storage, setItem: vi.fn((key: string, value: string) => {
    if (key === 'bharat-exam-radar:bookmarks' || key === 'bharat-exam-radar:profile') throw error
    storage.setItem(key, value)
  }) })
  const result = mutation === 'saveProfile' ? api.saveProfile(emptyProfile) : api[mutation]('job-1')
  await expect(result).rejects.toBe(error)
})

it.each(['saveBookmark', 'removeBookmark'] as const)('does not record pending %s when the primary write fails', async mutation => {
  const pendingKey = 'bharat-exam-radar:bookmarks:pending'
  const pending = JSON.stringify({ existing: { id: 'existing', saved: true } })
  values.set(pendingKey, pending)
  const error = new DOMException('Quota exceeded', 'QuotaExceededError')
  vi.stubGlobal('localStorage', { ...storage, setItem: vi.fn((key: string, value: string) => {
    if (key === 'bharat-exam-radar:bookmarks') throw error
    storage.setItem(key, value)
  }) })
  await expect(api[mutation]('job-1')).rejects.toBe(error)
  expect(values.get(pendingKey)).toBe(pending)
})

it.each(['saveBookmark', 'removeBookmark'] as const)('rolls back %s when pending storage fails', async mutation => {
  const key = 'bharat-exam-radar:bookmarks'
  const pendingKey = `${key}:pending`
  const previous = mutation === 'saveBookmark' ? null : JSON.stringify(['job-1'])
  if (previous !== null) values.set(key, previous)
  const pending = JSON.stringify({ existing: { id: 'existing', saved: true } })
  values.set(pendingKey, pending)
  const error = new Error('pending write failed')
  vi.stubGlobal('localStorage', { ...storage, setItem: (name: string, value: string) => {
    if (name === pendingKey) throw error
    storage.setItem(name, value)
  } })
  await expect(api[mutation]('job-1')).rejects.toBe(error)
  expect(values.get(key) ?? null).toBe(previous)
  expect(values.get(pendingKey)).toBe(pending)
})

it.each([false, true])('rolls back bookmark and pending state when snapshot write fails (existing: %s)', async existing => {
  const key = 'bharat-exam-radar:bookmarks'
  const pendingKey = `${key}:pending`
  const previous = existing ? JSON.stringify(['existing']) : null
  const pending = existing ? JSON.stringify({ existing: { id: 'existing', saved: true } }) : null
  if (previous !== null) values.set(key, previous)
  if (pending !== null) values.set(pendingKey, pending)
  const error = new DOMException('Quota exceeded', 'QuotaExceededError')
  vi.stubGlobal('localStorage', { ...storage, setItem: (name: string, value: string) => {
    if (name === `${key}:jobs:item:job-1`) throw error
    storage.setItem(name, value)
  } })
  await expect(api.saveBookmark('job-1', { id: 'job-1', title: 'Saved', organization: 'Board', category: 'SSC' })).rejects.toBe(error)
  expect(values.get(key) ?? null).toBe(previous)
  expect(values.get(pendingKey) ?? null).toBe(pending)
})

it('serializes mutations and reads current state after acquiring the lock', async () => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let queue = gate
  const request = vi.fn((name: string, callback: () => void) => {
    expect(name).toBe('bharat_exam_radar_bookmarks')
    const result = queue.then(callback)
    queue = result
    return result
  })
  vi.stubGlobal('navigator', { locks: { request } })
  const first = api.saveBookmark('first')
  const second = api.saveBookmark('second')
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['external']))
  values.set('bharat-exam-radar:bookmarks:pending', JSON.stringify({ external: { id: 'external', saved: true } }))
  expect(request).toHaveBeenCalledTimes(2)
  release()
  await Promise.all([first, second])
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual(['external', 'first', 'second'])
  expect(Object.keys(JSON.parse(values.get('bharat-exam-radar:bookmarks:pending')!))).toEqual(['external', 'first', 'second'])
})

it('returns migrated data when storage writes fail', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith('/bookmarks') ? ['job-1'] : { homeState: 'Bihar', preferredCenters: [], targetCategories: [] } })))
  vi.stubGlobal('localStorage', { ...storage, setItem: vi.fn(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError') }) })
  expect(await api.bookmarks()).toEqual(['job-1'])
  expect(await api.profile()).toMatchObject({ homeState: 'Bihar' })
})

it('sends browser bookmarks when syncing', async () => {
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['job-1', 2]))
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ jobs: [], portalStatuses: [] }) })
  vi.stubGlobal('fetch', fetchMock)
  await api.sync()
  expect(fetchMock).toHaveBeenCalledWith('/api/sync', expect.objectContaining({ method: 'POST', body: JSON.stringify({ bookmarkedIds: ['job-1', 2] }) }))
})

it('hydrates snapshots from job listings without adding saved jobs to filtered results', async () => {
  const old = { id: 1, title: 'Old', organization: 'Board', category: 'SSC' }
  const missing = { ...old, id: 2, title: 'Missing' }
  await api.saveBookmark(old.id, old)
  await api.saveBookmark(missing.id, missing)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ ...old, id: '1', title: 'Fresh', level: 'national' }] }))
  const jobs = await api.jobs({ categories: ['SSC'] })
  expect(jobs).toHaveLength(1)
  expect(await api.savedJobs()).toEqual([old, missing])
  await api.mergeSavedJobs(jobs)
  expect(await api.savedJobs()).toEqual([jobs[0], missing])
})

it('preserves the newest enrichment for matching revisions and replaces changed revisions', async () => {
  const prev = { id: 1, title: 'Enriched', organization: 'Board', category: 'SSC', dateModified: '2025-01-01', stageOneHash: 'a', enrichedAt: '2025-01-03T00:00:00Z' }
  await api.saveBookmark(prev.id, prev)
  const listing = { ...prev, title: 'Listing', enrichedAt: undefined }
  await api.mergeSavedJobs([listing])
  expect(await api.savedJobs()).toEqual([prev])
  await api.mergeSavedJobs([{ ...prev, title: 'Older', enrichedAt: '2025-01-02T00:00:00Z' }])
  expect(await api.savedJobs()).toEqual([prev])
  const newer = { ...prev, title: 'Newer', enrichedAt: '2025-01-04T00:00:00Z' }
  await api.mergeSavedJobs([newer])
  expect(await api.savedJobs()).toEqual([newer])
  const changedDate = { ...listing, dateModified: '2025-01-02' }
  await api.mergeSavedJobs([changedDate])
  expect(await api.savedJobs()).toEqual([changedDate])
  await api.mergeSavedJobs([prev])
  const changedHash = { ...listing, stageOneHash: 'b' }
  await api.mergeSavedJobs([changedHash])
  expect(await api.savedJobs()).toEqual([changedHash])
})

it.each([null, emptyProfile, { ...emptyProfile, name: '' }])('returns null for empty locally saved profiles', async profile => {
  values.set('bharat-exam-radar:profile', JSON.stringify(profile))
  expect(await api.profile()).toBeNull()
})

it('preserves a profile with only a name', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ name: 'Aspirant', homeState: '', preferredCenters: [], targetCategories: [] }) }))
  expect(await api.profile()).toMatchObject({ name: 'Aspirant' })
})

it('returns null for a null server profile', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => null }))
  expect(await api.profile()).toBeNull()
})

it('persists valid empty JSON responses', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith('/bookmarks') ? [] : { homeState: '', preferredCenters: [], targetCategories: [] } })))
  await api.bookmarks(); await api.profile()
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual([])
  expect(values.has('bharat-exam-radar:profile')).toBe(true)
})


it('merges pending changes after a transient migration failure', async () => {
  const fetchMock = vi.fn().mockImplementation(async (_url: string, options: RequestInit) => {
    if (options.method) throw new Error('offline')
    if (fetchMock.mock.calls.filter(call => !call[1].method).length === 1) throw new Error('offline')
    return { ok: true, json: async () => ['server', 'removed'] }
  })
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.bookmarks()).toEqual([])
  await api.saveBookmark('added')
  await api.removeBookmark('removed')
  expect(await api.bookmarks()).toEqual(['server', 'added'])
})

it('keeps writes local after migration', async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
  vi.stubGlobal('fetch', fetchMock)
  values.set('bharat-exam-radar:bookmarks', JSON.stringify([]))
  values.set('bharat-exam-radar:profile', JSON.stringify(null))
  values.set('bharat-exam-radar:bookmarks:migrated', '1')
  await api.saveBookmark(123)
  expect(await api.bookmarks()).toEqual([123])
  await api.removeBookmark(123)
  expect(await api.bookmarks()).toEqual([])
  const profile = { ...emptyProfile, homeState: 'Bihar' }
  await api.saveProfile(profile)
  expect(await api.profile()).toEqual(profile)
  expect(fetchMock).not.toHaveBeenCalled()
})

it('merges changes made while migration is in flight', async () => {
  let resolveServer!: (value: unknown) => void
  const server = new Promise(resolve => { resolveServer = resolve })
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: string, options: RequestInit) => options.method ? { ok: false, status: 404 } : server))
  const migration = api.bookmarks()
  await api.saveBookmark('added')
  await api.removeBookmark('removed')
  resolveServer({ ok: true, json: async () => ['server', 'removed'] })
  expect(await migration).toEqual(['server', 'added'])
})

it('migrates object-shaped bookmarks and merges pending changes', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ bookmarks: ['server', 'removed'] }) }))
  await api.saveBookmark('added')
  await api.removeBookmark('removed')
  expect(await api.bookmarks()).toEqual(['server', 'added'])
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual(['server', 'added'])
  expect(values.has('bharat-exam-radar:bookmarks:pending')).toBe(false)
})

it('retains pruned bookmarked jobs and prefers fresh server versions', async () => {
  const old = { id: 1, title: 'Old title', organization: 'Board', category: 'SSC' }
  const fresh = { ...old, id: '1', title: 'Fresh title' }
  const other = { id: 2, title: 'Other', organization: 'Board', category: 'SSC' }
  await api.saveBookmark(old.id, old)
  expect(await api.mergeSavedJobs([other])).toEqual([other])
  expect(await api.savedJobs()).toEqual([old])
  expect(await api.mergeSavedJobs([fresh, other])).toEqual([fresh, other])
  expect(await api.savedJobs()).toEqual([fresh])
  await api.removeBookmark(1)
  expect(await api.mergeSavedJobs([])).toEqual([])
})

it('hydrates migrated bookmarks when jobs resolve before migration', async () => {
  let releaseBookmarks!: (value: unknown) => void
  const delayedBookmarks = new Promise(resolve => { releaseBookmarks = resolve })
  vi.stubGlobal('fetch', vi.fn((url: string) => url.endsWith('/bookmarks')
    ? delayedBookmarks
    : Promise.resolve({ ok: true, json: async () => [{ id: 'migrated', title: 'Saved', organization: 'Board', category: 'SSC', level: 'national' }] })))
  const bookmarks = api.bookmarks()
  const jobs = await api.jobs()
  releaseBookmarks({ ok: true, json: async () => ['migrated'] })
  await bookmarks
  await api.mergeSavedJobs(jobs)
  expect(await api.savedJobs()).toEqual(jobs)
})

it('does not refresh bookmarked snapshots when fetching job details', async () => {
  const job = { id: 'job-1', title: 'Saved', organization: 'Board', category: 'SSC' }
  await api.saveBookmark(job.id, job)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...job, title: 'Updated', level: 'national', summary: 'Details' }) }))
  const detail = await api.jobDetail(job.id)
  expect(detail.title).toBe('Updated')
  expect(await api.savedJobs()).toEqual([job])
})

it('serializes fallback mutations inside IndexedDB readwrite transactions', async () => {
  vi.stubGlobal('navigator', {})
  let release!: () => void
  let queue = new Promise<void>(resolve => { release = resolve })
  const transaction = vi.fn((_store: string, mode: string) => {
    expect(mode).toBe('readwrite')
    const tx = { oncomplete: () => {}, onabort: () => {}, onerror: () => {}, objectStore: () => ({ get: () => {
      const request = { onsuccess: () => {} }
      queue = queue.then(() => { request.onsuccess(); tx.oncomplete() })
      return request
    } }) }
    return tx
  })
  const db = { transaction, close: vi.fn() }
  vi.stubGlobal('indexedDB', { open: () => {
    const request = { result: db, onsuccess: () => {}, onupgradeneeded: () => {}, onerror: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  } })
  const first = api.saveBookmark('first')
  const second = api.saveBookmark('second')
  await Promise.resolve(); await Promise.resolve()
  expect(values.has('bharat-exam-radar:bookmarks')).toBe(false)
  values.set('bharat-exam-radar:bookmarks', JSON.stringify(['external']))
  release()
  await Promise.all([first, second])
  expect(transaction).toHaveBeenCalledTimes(2)
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual(['external', 'first', 'second'])
  expect(db.close).toHaveBeenCalledTimes(2)
})
