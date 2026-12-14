import type { Job, Meta, Profile, ApiJob, ApiMeta, ApiProfile, SyncResult } from './types'
class UnsupportedEndpointError extends Error {}
async function request<T>(path: string, options?: RequestInit, migration = false): Promise<T> { const response = await fetch(`/api${path}`, { ...options, signal: options?.signal ?? (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(path === '/sync' ? 120000 : path.startsWith('/jobs/') ? 75000 : 15000) : undefined), headers: { 'Content-Type': 'application/json', ...options?.headers } }); if (!response.ok) { if (migration && [404, 405, 501].includes(response.status)) throw new UnsupportedEndpointError(); throw new Error(`${response.status} ${response.statusText}`) } if (migration && (response.status === 204 || response.headers?.get('content-type')?.toLowerCase().includes('text/html'))) throw new UnsupportedEndpointError(); if (response.status === 204) return undefined as T; return response.json() as Promise<T> }
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const mapJob = (j: ApiJob): Job => ({ ...j, enrichedAt: j.enrichedAt, level: j.level === 'national' ? 'National' : 'State', state: j.state, status: j.status, publishedAt: j.postedAt, description: j.summary })
const mapMeta = (m: ApiMeta): Meta => ({ examCenters: m.examCenters, trending: m.trending, kpis: m.kpis, portals: m.portalStatuses.map(p => ({ name: p.name, status: p.status, lastSynced: p.lastSyncedAt, error: p.error, fetchedCount: p.fetchedCount })), statesCovered: m.states.length, portalsSynced: m.portalStatuses.filter(p => p.status === 'ok').length })
const readLocal = <T>(key: string, fallback: T): T => { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback } }
const hasLocal = (key: string): boolean => { try { return localStorage.getItem(key) !== null } catch { return false } }
const writeLocal = (key: string, value: unknown): boolean => { try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false } }
const removeLocal = (key: string): void => { try { localStorage.removeItem(key) } catch { /* Storage may be unavailable. */ } }
const bookmarksKey = 'bharat-exam-radar:bookmarks', profileKey = 'bharat-exam-radar:profile'
const snapshotsKey = `${bookmarksKey}:jobs`
const snapshotItemKey = (id: string | number) => `${snapshotsKey}:item:${encodeURIComponent(String(id))}`
export const pickFresherJob = (current: Job | undefined, candidate: Job): Job => {
  const sameRevision = current && (current.dateModified ?? '') === (candidate.dateModified ?? '') && (current.stageOneHash ?? '') === (candidate.stageOneHash ?? '')
  return sameRevision && current.enrichedAt && (!candidate.enrichedAt || Date.parse(current.enrichedAt) > Date.parse(candidate.enrichedAt)) ? current : candidate
}
const mergeSavedJobs = (jobs: Job[], strict = false): Job[] => {
  if (typeof localStorage === 'undefined') return jobs
  const ids = new Set(localBookmarkIds().map(String))
  const snapshots = readLocal<Record<string, Job>>(snapshotsKey, {})
  for (const job of jobs) if (ids.has(String(job.id))) {
    const op = opRecord(job.id)
    if (op?.saved === false) continue
    const snapshot = pickFresherJob(bookmarkSnapshot(job.id, snapshots, op), job)
    const key = snapshotItemKey(job.id)
    const value = snapshot
    if (strict) localStorage.setItem(key, JSON.stringify(value))
    else writeLocal(key, value)
  }
  return jobs
}
const migrations = new Map<string, Promise<unknown>>()
const migrate = async <T>(key: string, fallback: T, fetchValue: () => Promise<T>): Promise<T> => {
  if (hasLocal(key)) return readLocal(key, fallback)
  let pending = migrations.get(key) as Promise<T> | undefined
  if (!pending) {
    pending = (async () => {
      let value: T
      try { value = await fetchValue() } catch (error) {
        if (hasLocal(key)) return readLocal(key, fallback)
        if (!(error instanceof UnsupportedEndpointError)) return fallback
        value = fallback
      }
      if (hasLocal(key)) return readLocal(key, fallback)
      writeLocal(key, value)
      return value
    })()
    migrations.set(key, pending)
    void pending.finally(() => migrations.delete(key)).catch(() => {})
  }
  return pending
}
const bookmarkPendingKey = `${bookmarksKey}:pending`
const bookmarkMigratedKey = `${bookmarksKey}:migrated`
const bookmarkOpPrefix = `${bookmarksKey}:op:`
const bookmarkSeedPrefix = `${bookmarksKey}:seed:`
type BookmarkOp = { id: string | number; saved: boolean; job?: Job; clearedLegacy?: boolean }
type BookmarkChanges = Record<string, BookmarkOp>
const bookmarkOpKey = (id: string | number) => bookmarkOpPrefix + encodeURIComponent(String(id))
const bookmarkSeedKey = (id: string | number) => bookmarkSeedPrefix + encodeURIComponent(String(id))
const opRecord = (id: string | number) => readLocal<BookmarkOp | undefined>(bookmarkOpKey(id), undefined)
const bookmarkSnapshot = (id: string | number, legacy: Record<string, Job>, op = opRecord(id)): Job | undefined => {
  if (op?.saved === false) return undefined
  let snapshot = op?.clearedLegacy ? undefined : legacy[String(id)]
  if (op?.job) snapshot = pickFresherJob(snapshot, op.job)
  const item = readLocal<Job | undefined>(snapshotItemKey(id), undefined)
  if (item) snapshot = pickFresherJob(snapshot, item)
  return snapshot
}
const mergeBookmarkIds = (server: (string | number)[], local: (string | number)[], changes: BookmarkChanges) => {
  const merged = server.filter(id => changes[String(id)]?.saved !== false)
  for (const id of local) if (changes[String(id)]?.saved !== false && !merged.some(value => String(value) === String(id))) merged.push(id)
  for (const change of Object.values(changes)) if (change.saved && !merged.some(id => String(id) === String(change.id))) merged.push(change.id)
  return merged
}
const readBookmarkOps = (): BookmarkChanges => {
  const changes: BookmarkChanges = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(bookmarkOpPrefix)) continue
      const change = readLocal<BookmarkOp | null>(key, null)
      if (change && (typeof change.id === 'string' || typeof change.id === 'number') && typeof change.saved === 'boolean') changes[String(change.id)] = change
    }
  } catch { /* Storage may be unavailable. */ }
  return changes
}
const readBookmarkSeeds = (): (string | number)[] => {
  const seeds: (string | number)[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(bookmarkSeedPrefix)) continue
      const id = readLocal<unknown>(key, null)
      if (typeof id === 'string' || typeof id === 'number') seeds.push(id)
    }
  } catch { /* Storage may be unavailable. */ }
  return seeds
}
const localBookmarkIds = () => mergeBookmarkIds(mergeBookmarkIds(readBookmarkSeeds(), readLocal(bookmarksKey, []), readLocal(bookmarkPendingKey, {})), [], readBookmarkOps())
let bookmarkTail: Promise<void> = Promise.resolve()
const withBookmarkLock = async <T>(action: (fallback?: boolean) => T, snapshotIds: (string | number)[] = []): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    let actionError: unknown
    let failed = false
    const result = await navigator.locks.request('bharat_exam_radar_bookmarks', async () => {
      try { return await action() } catch (error) { failed = true; actionError = error }
    })
    if (failed) throw actionError
    return result as T
  }
  const serializationError = () => new Error('Bookmark writes cannot be safely serialized without Web Locks or IndexedDB.')
  if (typeof indexedDB === 'undefined') {
    const result = bookmarkTail.then(() => action(true))
    bookmarkTail = result.then(() => {}, () => {})
    return result
  }
  let db: IDBDatabase
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('bharat-exam-radar-bookmark-lock', 1)
      request.onupgradeneeded = () => { request.result.createObjectStore('lock') }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } catch { throw serializationError() }
  return new Promise<T>((resolve, reject) => {
    let value: T
    let actionError: unknown
    let failed = false
    let settled = false
    let ran = false
    let previous: Map<string, string | null> | undefined
    const bookmarkKeys = () => {
      const keys = new Set([bookmarksKey, bookmarkPendingKey, snapshotsKey, bookmarkMigratedKey, ...snapshotIds.flatMap(id => [snapshotItemKey(id), bookmarkOpPrefix + encodeURIComponent(String(id))])])
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key?.startsWith(bookmarksKey)) keys.add(key)
      }
      return keys
    }
    const finishFailure = (err?: unknown) => {
      if (settled) return
      settled = true
      if (ran && previous) {
        try { for (const key of bookmarkKeys()) if (!previous.has(key)) localStorage.removeItem(key) } catch { /* Storage may be unavailable. */ }
        for (const [key, value] of previous) {
          try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* Storage may be unavailable. */ }
        }
      }
      db.close()
      reject(failed ? actionError : (err ?? serializationError()))
    }
    try {
      const transaction = db.transaction('lock', 'readwrite')
      const request = transaction.objectStore('lock').get('bookmarks')
      request.onsuccess = () => {
        if (settled) return
        try { previous = new Map([...bookmarkKeys()].map(key => [key, localStorage.getItem(key)])) } catch { /* Storage may be unavailable. */ }
        ran = true
        try { value = action() } catch (error) { failed = true; actionError = error; transaction.abort() }
      }
      request.onerror = () => finishFailure(request.error)
      transaction.oncomplete = () => { if (!settled) { settled = true; db.close(); resolve(value) } }
      transaction.onabort = transaction.onerror = () => finishFailure(transaction.error)
    } catch (error) { finishFailure(error) }
  })
}
const recordBookmarkChange = (id: string | number, saved: boolean, hadBookmarks: boolean) => {
  if (hadBookmarks && readLocal<number>(bookmarkMigratedKey, 0) === 1 && !hasLocal(bookmarkPendingKey)) return
  const changes = readLocal<BookmarkChanges>(bookmarkPendingKey, {})
  changes[String(id)] = { id, saved }
  localStorage.setItem(bookmarkPendingKey, JSON.stringify(changes))
}
const mutateBookmark = (id: string | number, saved: boolean, job?: Job) => withBookmarkLock(fallback => {
  const opKey = bookmarkOpKey(id)
  if (fallback) {
    const op = opRecord(id)
    const existing = bookmarkSnapshot(id, readLocal<Record<string, Job>>(snapshotsKey, {}), op)
    const snapshot = job ? pickFresherJob(existing, job) : existing
    localStorage.setItem(opKey, JSON.stringify({ id, saved, ...(saved && snapshot ? { job: snapshot } : {}), clearedLegacy: true }))
    if (!saved) localStorage.removeItem(snapshotItemKey(id))
    return
  }
  const previous = localStorage.getItem(bookmarksKey)
  let bookmarks = localBookmarkIds()
  if (saved && !bookmarks.some(value => String(value) === String(id))) bookmarks.push(id)
  if (!saved) bookmarks = bookmarks.filter(value => String(value) !== String(id))
  localStorage.setItem(bookmarksKey, JSON.stringify(bookmarks))
  const previousPending = localStorage.getItem(bookmarkPendingKey)
  const previousOp = localStorage.getItem(opKey)
  const itemKey = snapshotItemKey(id)
  const previousItem = localStorage.getItem(itemKey)
  const previousSnapshots = localStorage.getItem(snapshotsKey)
  let recorded = false
  let opRecorded = false
  try {
    recordBookmarkChange(id, saved, previous !== null)
    recorded = true
    if (previousOp !== null) {
      const op = opRecord(id)
      const current = op?.saved ? op.job : undefined
      const snapshot = job ? pickFresherJob(current, job) : current
      localStorage.setItem(opKey, JSON.stringify({ id, saved, ...(saved && snapshot ? { job: snapshot } : {}), clearedLegacy: true }))
      opRecorded = true
    }
    if (!saved) {
      const snapshots = readLocal<Record<string, Job>>(snapshotsKey, {})
      if (Object.hasOwn(snapshots, String(id))) {
        delete snapshots[String(id)]
        if (Object.keys(snapshots).length) localStorage.setItem(snapshotsKey, JSON.stringify(snapshots))
        else localStorage.removeItem(snapshotsKey)
      }
      localStorage.removeItem(itemKey)
    }
    else if (job) mergeSavedJobs([job], true)
  } catch (error) {
    if (previous === null) localStorage.removeItem(bookmarksKey)
    else localStorage.setItem(bookmarksKey, previous)
    if (recorded) {
      if (previousPending === null) localStorage.removeItem(bookmarkPendingKey)
      else localStorage.setItem(bookmarkPendingKey, previousPending)
    }
    if (opRecorded) {
      if (previousOp === null) localStorage.removeItem(opKey)
      else localStorage.setItem(opKey, previousOp)
    }
    if (previousItem === null) localStorage.removeItem(itemKey)
    else localStorage.setItem(itemKey, previousItem)
    if (previousSnapshots === null) localStorage.removeItem(snapshotsKey)
    else localStorage.setItem(snapshotsKey, previousSnapshots)
    throw error
  }
}, [id])
const migrateBookmarks = async (): Promise<(string | number)[]> => {
  if (readLocal<number>(bookmarkMigratedKey, 0) === 1) return localBookmarkIds()
  let pending = migrations.get(bookmarksKey) as Promise<(string | number)[]> | undefined
  if (!pending) {
    pending = (async () => {
      let server: (string | number)[]
      try { const response = await request<(string | number)[] | { bookmarks: (string | number)[] }>('/bookmarks', undefined, true); server = Array.isArray(response) ? response : response.bookmarks } catch (error) {
        if (!(error instanceof UnsupportedEndpointError)) return localBookmarkIds()
        server = []
      }
      try { return await withBookmarkLock(fallback => {
        if (readLocal<number>(bookmarkMigratedKey, 0) === 1) return localBookmarkIds()
        const merged = mergeBookmarkIds(mergeBookmarkIds(server, readLocal(bookmarksKey, []), readLocal(bookmarkPendingKey, {})), [], readBookmarkOps())
        if (fallback) {
          for (const id of [...server, ...readLocal<(string | number)[]>(bookmarksKey, [])]) localStorage.setItem(bookmarkSeedKey(id), JSON.stringify(id))
          localStorage.setItem(bookmarkMigratedKey, '1')
          return localBookmarkIds()
        }
        if (!fallback && writeLocal(bookmarksKey, merged) && writeLocal(bookmarkMigratedKey, 1)) removeLocal(bookmarkPendingKey)
        return merged
      }) } catch {
        return mergeBookmarkIds(mergeBookmarkIds(server, readLocal(bookmarksKey, []), readLocal(bookmarkPendingKey, {})), [], readBookmarkOps())
      }
    })()
    migrations.set(bookmarksKey, pending)
    void pending.finally(() => migrations.delete(bookmarksKey)).catch(() => {})
  }
  return pending
}
export const api = {
  localBookmarks: (): (string | number)[] => localBookmarkIds(),
  jobs: (filters?: { includeNational?: boolean; categories?: string[] }) => { const query = new URLSearchParams(); if (filters?.includeNational !== undefined) query.set('includeNational', String(filters.includeNational)); filters?.categories?.forEach(category => query.append('category', category)); const suffix = query.toString(); return request<ApiJob[]>(`/jobs${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' }).then(jobs => jobs.map(mapJob)) },
  jobDetail: (id: string | number): Promise<Job> => request<ApiJob>(`/jobs/${encodeURIComponent(id)}`).then(mapJob),
  mergeSavedJobs: (jobs: Job[]): Promise<Job[]> => withBookmarkLock(() => mergeSavedJobs(jobs), jobs.map(job => job.id)),
  savedJobs: async (): Promise<Job[]> => { const legacy = readLocal<Record<string, Job>>(snapshotsKey, {}); return localBookmarkIds().map(id => bookmarkSnapshot(id, legacy)).filter((job): job is Job => !!job) },
  meta: () => request<ApiMeta>('/meta', { cache: 'no-store' }).then(mapMeta),
  bookmarks: async (): Promise<(string | number)[] | { bookmarks: (string | number)[] }> => migrateBookmarks(),
  saveBookmark: (id: string | number, job?: Job) => mutateBookmark(id, true, job),
  removeBookmark: (id: string | number) => mutateBookmark(id, false),
  profile: async (): Promise<Profile | null> => { const p = await migrate<(Profile & { name?: string }) | null>(profileKey, null, async () => { const p = await request<ApiProfile | null>('/profile', undefined, true); return p ? { ...(p.name ? { name: p.name } : {}), homeState: p.homeState, preferredCenters: p.preferredCenters, age: p.age ?? '', qualification: p.qualification ?? '', targetExams: p.targetCategories } : null }); return p && (p.name?.trim() || p.homeState?.trim() || p.age || p.qualification?.trim() || p.preferredCenters?.length || p.targetExams?.length) ? p : null },
  saveProfile: async (profile: Profile) => { localStorage.setItem(profileKey, JSON.stringify(profile)) },
  sync: async (): Promise<SyncResult> => { if (!import.meta.env.VITE_CF_DEPLOY) return request<SyncResult>('/sync', json('POST', { bookmarkedIds: localBookmarkIds() })); const [jobs, meta] = await Promise.all([request<ApiJob[]>('/jobs', { cache: 'no-store' }), request<ApiMeta>('/meta?refresh=1', { cache: 'no-store' })]); return { jobs, portalStatuses: meta.portalStatuses } },
}
