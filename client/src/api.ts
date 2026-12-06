import type { Job, Meta, Profile, ApiJob, ApiMeta, ApiProfile, SyncResult } from './types'
class UnsupportedEndpointError extends Error {}
async function request<T>(path: string, options?: RequestInit, migration = false): Promise<T> { const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); if (!response.ok) { if (migration && [404, 405, 501].includes(response.status)) throw new UnsupportedEndpointError(); throw new Error(`${response.status} ${response.statusText}`) } if (migration && (response.status === 204 || response.headers?.get('content-type')?.toLowerCase().includes('text/html'))) throw new UnsupportedEndpointError(); if (response.status === 204) return undefined as T; return response.json() as Promise<T> }
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const mapJob = (j: ApiJob): Job => ({ ...j, enrichedAt: j.enrichedAt, level: j.level === 'national' ? 'National' : 'State', state: j.state, status: j.status, publishedAt: j.postedAt, description: j.summary })
const mapMeta = (m: ApiMeta): Meta => ({ examCenters: m.examCenters, trending: m.trending, kpis: m.kpis, portals: m.portalStatuses.map(p => ({ name: p.name, status: p.status, lastSynced: p.lastSyncedAt, error: p.error, fetchedCount: p.fetchedCount })), statesCovered: m.states.length, portalsSynced: m.portalStatuses.filter(p => p.status === 'ok').length })
const readLocal = <T>(key: string, fallback: T): T => { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback } }
const hasLocal = (key: string): boolean => { try { return localStorage.getItem(key) !== null } catch { return false } }
const writeLocal = (key: string, value: unknown): boolean => { try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false } }
const removeLocal = (key: string): void => { try { localStorage.removeItem(key) } catch { /* Storage may be unavailable. */ } }
const bookmarksKey = 'bharat-exam-radar:bookmarks', profileKey = 'bharat-exam-radar:profile'
const snapshotsKey = `${bookmarksKey}:jobs`
export const pickFresherJob = (current: Job | undefined, candidate: Job): Job => {
  const sameRevision = current && (current.dateModified ?? '') === (candidate.dateModified ?? '') && (current.stageOneHash ?? '') === (candidate.stageOneHash ?? '')
  return sameRevision && current.enrichedAt && (!candidate.enrichedAt || Date.parse(current.enrichedAt) > Date.parse(candidate.enrichedAt)) ? current : candidate
}
const mergeSavedJobs = (jobs: Job[], strict = false): Job[] => {
  if (typeof localStorage === 'undefined') return jobs
  const ids = new Set(readLocal<(string | number)[]>(bookmarksKey, []).map(String))
  const snapshots = readLocal<Record<string, Job>>(snapshotsKey, {})
  for (const job of jobs) if (ids.has(String(job.id))) {
    const id = String(job.id)
    snapshots[id] = pickFresherJob(snapshots[id], job)
  }
  for (const id of Object.keys(snapshots)) if (!ids.has(id)) delete snapshots[id]
  if (Object.keys(snapshots).length) {
    if (strict) localStorage.setItem(snapshotsKey, JSON.stringify(snapshots))
    else writeLocal(snapshotsKey, snapshots)
  }
  else removeLocal(snapshotsKey)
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
type BookmarkChanges = Record<string, { id: string | number; saved: boolean }>
let bookmarkLockTail: Promise<void> = Promise.resolve()
const bookmarkLeaseKey = `${bookmarksKey}:lock`
const withBookmarkLease = async <T>(action: () => T): Promise<T> => {
  const owner = `${Date.now()}-${Math.random()}-${Math.random()}`
  let acquired = false
  while (!acquired) {
    try {
      const raw = localStorage.getItem(bookmarkLeaseKey)
      let lease: { owner?: string; expires?: number } | null = null
      try { lease = raw ? JSON.parse(raw) : null } catch { /* Treat malformed leases as expired. */ }
      if (!lease || typeof lease.expires !== 'number' || lease.expires <= Date.now()) {
        localStorage.setItem(bookmarkLeaseKey, JSON.stringify({ owner, expires: Date.now() + 5000 }))
        await new Promise<void>(resolve => setTimeout(resolve, 4 + Math.floor(Math.random() * 8)))
        acquired = JSON.parse(localStorage.getItem(bookmarkLeaseKey) ?? 'null')?.owner === owner
      }
    } catch { return action() }
    if (!acquired) await new Promise<void>(resolve => setTimeout(resolve, 10 + Math.floor(Math.random() * 11)))
  }
  try { return action() } finally {
    try {
      if (JSON.parse(localStorage.getItem(bookmarkLeaseKey) ?? 'null')?.owner === owner) localStorage.removeItem(bookmarkLeaseKey)
    } catch { /* Storage may be unavailable. */ }
  }
}
const withBookmarkLock = async <T>(action: () => T): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    let actionError: unknown
    let failed = false
    const result = await navigator.locks.request('bharat_exam_radar_bookmarks', async () => {
      try { return await action() } catch (error) { failed = true; actionError = error }
    })
    if (failed) throw actionError
    return result as T
  }
  const queued = () => {
    const result = bookmarkLockTail.then(() => withBookmarkLease(action))
    bookmarkLockTail = result.then(() => {}, () => {})
    return result
  }
  if (typeof indexedDB === 'undefined') return queued()
  let db: IDBDatabase
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('bharat-exam-radar-bookmark-lock', 1)
      request.onupgradeneeded = () => { request.result.createObjectStore('lock') }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } catch { return queued() }
  return new Promise<T>((resolve, reject) => {
    let value: T
    let actionError: unknown
    let failed = false
    let ran = false
    let settled = false
    const finishFailure = () => {
      if (settled) return
      settled = true
      db.close()
      if (!ran) resolve(queued())
      else if (failed) reject(actionError)
      else resolve(value)
    }
    try {
      const transaction = db.transaction('lock', 'readwrite')
      const request = transaction.objectStore('lock').get('bookmarks')
      request.onsuccess = () => {
        if (settled) return
        try { ran = true; value = action() } catch (error) { failed = true; actionError = error; transaction.abort() }
      }
      request.onerror = finishFailure
      transaction.oncomplete = () => { if (!settled) { settled = true; db.close(); resolve(value) } }
      transaction.onabort = transaction.onerror = finishFailure
    } catch { finishFailure() }
  })
}
const recordBookmarkChange = (id: string | number, saved: boolean, hadBookmarks: boolean) => {
  if (hadBookmarks && readLocal<number>(bookmarkMigratedKey, 0) === 1 && !hasLocal(bookmarkPendingKey)) return
  const changes = readLocal<BookmarkChanges>(bookmarkPendingKey, {})
  changes[String(id)] = { id, saved }
  localStorage.setItem(bookmarkPendingKey, JSON.stringify(changes))
}
const mutateBookmark = (id: string | number, saved: boolean, job?: Job) => withBookmarkLock(() => {
  const previous = localStorage.getItem(bookmarksKey)
  let bookmarks = readLocal<(string | number)[]>(bookmarksKey, [])
  if (saved && !bookmarks.some(value => String(value) === String(id))) bookmarks.push(id)
  if (!saved) bookmarks = bookmarks.filter(value => String(value) !== String(id))
  localStorage.setItem(bookmarksKey, JSON.stringify(bookmarks))
  const previousPending = localStorage.getItem(bookmarkPendingKey)
  let recorded = false
  try {
    recordBookmarkChange(id, saved, previous !== null)
    recorded = true
    if (!saved || job) mergeSavedJobs(job ? [job] : [], saved && !!job)
  } catch (error) {
    if (previous === null) localStorage.removeItem(bookmarksKey)
    else localStorage.setItem(bookmarksKey, previous)
    if (recorded) {
      if (previousPending === null) localStorage.removeItem(bookmarkPendingKey)
      else localStorage.setItem(bookmarkPendingKey, previousPending)
    }
    throw error
  }
})
const migrateBookmarks = async (): Promise<(string | number)[]> => {
  if (readLocal<number>(bookmarkMigratedKey, 0) === 1) return readLocal(bookmarksKey, [])
  let pending = migrations.get(bookmarksKey) as Promise<(string | number)[]> | undefined
  if (!pending) {
    pending = (async () => {
      let server: (string | number)[]
      try { const response = await request<(string | number)[] | { bookmarks: (string | number)[] }>('/bookmarks', undefined, true); server = Array.isArray(response) ? response : response.bookmarks } catch (error) {
        if (!(error instanceof UnsupportedEndpointError)) return readLocal(bookmarksKey, [])
        server = []
      }
      try { return await withBookmarkLock(() => {
        if (readLocal<number>(bookmarkMigratedKey, 0) === 1) return readLocal(bookmarksKey, [])
        const changes = readLocal<BookmarkChanges>(bookmarkPendingKey, {})
        const merged = server.filter(id => changes[String(id)]?.saved !== false)
        for (const id of readLocal<(string | number)[]>(bookmarksKey, [])) if (changes[String(id)]?.saved !== false && !merged.some(value => String(value) === String(id))) merged.push(id)
        for (const change of Object.values(changes)) if (change.saved && !merged.some(id => String(id) === String(change.id))) merged.push(change.id)
        if (writeLocal(bookmarksKey, merged) && writeLocal(bookmarkMigratedKey, 1)) removeLocal(bookmarkPendingKey)
        return merged
      }) } catch (error) {
        if (error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'SecurityError')) return server
        throw error
      }
    })()
    migrations.set(bookmarksKey, pending)
    void pending.finally(() => migrations.delete(bookmarksKey)).catch(() => {})
  }
  return pending
}
export const api = {
  jobs: (filters?: { includeNational?: boolean; categories?: string[] }) => { const query = new URLSearchParams(); if (filters?.includeNational !== undefined) query.set('includeNational', String(filters.includeNational)); filters?.categories?.forEach(category => query.append('category', category)); const suffix = query.toString(); return request<ApiJob[]>(`/jobs${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' }).then(jobs => jobs.map(mapJob)) },
  jobDetail: (id: string | number): Promise<Job> => request<ApiJob>(`/jobs/${encodeURIComponent(id)}`).then(mapJob),
  mergeSavedJobs: (jobs: Job[]): Promise<Job[]> => withBookmarkLock(() => mergeSavedJobs(jobs)),
  savedJobs: (): Promise<Job[]> => withBookmarkLock(() => { const ids = new Set(readLocal<(string | number)[]>(bookmarksKey, []).map(String)); return Object.values(readLocal<Record<string, Job>>(snapshotsKey, {})).filter(job => ids.has(String(job.id))) }),
  meta: () => request<ApiMeta>('/meta').then(mapMeta),
  bookmarks: async (): Promise<(string | number)[] | { bookmarks: (string | number)[] }> => migrateBookmarks(),
  saveBookmark: (id: string | number, job?: Job) => mutateBookmark(id, true, job),
  removeBookmark: (id: string | number) => mutateBookmark(id, false),
  profile: async (): Promise<Profile | null> => { const p = await migrate<(Profile & { name?: string }) | null>(profileKey, null, async () => { const p = await request<ApiProfile | null>('/profile', undefined, true); return p ? { ...(p.name ? { name: p.name } : {}), homeState: p.homeState, preferredCenters: p.preferredCenters, age: p.age ?? '', qualification: p.qualification ?? '', targetExams: p.targetCategories } : null }); return p && (p.name?.trim() || p.homeState?.trim() || p.age || p.qualification?.trim() || p.preferredCenters?.length || p.targetExams?.length) ? p : null },
  saveProfile: async (profile: Profile) => { localStorage.setItem(profileKey, JSON.stringify(profile)) },
  sync: async (): Promise<SyncResult> => { if (!import.meta.env.VITE_CF_DEPLOY) return request<SyncResult>('/sync', json('POST', { bookmarkedIds: readLocal<(string | number)[]>(bookmarksKey, []) })); const [jobs, meta] = await Promise.all([request<ApiJob[]>('/jobs', { cache: 'no-store' }), request<ApiMeta>('/meta')]); return { jobs, portalStatuses: meta.portalStatuses } },
}
