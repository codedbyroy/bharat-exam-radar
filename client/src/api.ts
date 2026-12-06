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
const mergeSavedJobs = (jobs: Job[]): Job[] => {
  if (typeof localStorage === 'undefined') return jobs
  const ids = new Set(readLocal<(string | number)[]>(bookmarksKey, []).map(String))
  const snapshots = readLocal<Record<string, Job>>(snapshotsKey, {})
  const present = new Set(jobs.map(job => String(job.id)))
  for (const job of jobs) if (ids.has(String(job.id))) snapshots[String(job.id)] = job
  for (const id of Object.keys(snapshots)) if (!ids.has(id)) delete snapshots[id]
  if (Object.keys(snapshots).length) writeLocal(snapshotsKey, snapshots)
  else removeLocal(snapshotsKey)
  return [...jobs, ...Object.values(snapshots).filter(job => ids.has(String(job.id)) && !present.has(String(job.id)))]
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
type BookmarkChanges = Record<string, { id: string | number; saved: boolean }>
let bookmarkLockTail: Promise<void> = Promise.resolve()
const bookmarkLeaseKey = `${bookmarksKey}:lease`
const withBookmarkLease = async <T>(action: () => T | Promise<T>): Promise<T> => {
  const owner = `${Date.now()}-${Math.random()}-${Math.random()}`
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const lease = readLocal<{ owner: string; expires: number } | null>(bookmarkLeaseKey, null)
    if (!lease || lease.expires <= Date.now()) {
      localStorage.setItem(bookmarkLeaseKey, JSON.stringify({ owner, expires: Date.now() + 2000 }))
      await new Promise(resolve => setTimeout(resolve, 20))
      const acquired = readLocal<{ owner: string; expires: number } | null>(bookmarkLeaseKey, null)
      if (acquired?.owner === owner && acquired.expires > Date.now()) {
        try { return await action() }
        finally {
          if (readLocal<{ owner: string } | null>(bookmarkLeaseKey, null)?.owner === owner) removeLocal(bookmarkLeaseKey)
        }
      }
    }
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error('Timed out acquiring bookmark lock')
}
const withBookmarkLock = async <T>(action: () => T | Promise<T>): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    const result = await navigator.locks.request('bharat_exam_radar_bookmarks', async () => {
      try { return { ok: true as const, value: await action() } }
      catch (error) { return { ok: false as const, error } }
    })
    if (!result.ok) throw result.error
    return result.value
  }
  const result = bookmarkLockTail.then(() => withBookmarkLease(action))
  bookmarkLockTail = result.then(() => {}).catch(() => {})
  return result
}
const recordBookmarkChange = (id: string | number, saved: boolean, hadBookmarks: boolean) => {
  if (hadBookmarks && !hasLocal(bookmarkPendingKey)) return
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
  try { recordBookmarkChange(id, saved, previous !== null) } catch (error) {
    if (previous === null) localStorage.removeItem(bookmarksKey)
    else localStorage.setItem(bookmarksKey, previous)
    throw error
  }
  if (!saved || job) mergeSavedJobs(job ? [job] : [])
})
const migrateBookmarks = async (): Promise<(string | number)[]> => {
  if (hasLocal(bookmarksKey) && !hasLocal(bookmarkPendingKey)) return readLocal(bookmarksKey, [])
  let pending = migrations.get(bookmarksKey) as Promise<(string | number)[]> | undefined
  if (!pending) {
    pending = (async () => {
      let server: (string | number)[]
      try { const response = await request<(string | number)[] | { bookmarks: (string | number)[] }>('/bookmarks', undefined, true); server = Array.isArray(response) ? response : response.bookmarks } catch (error) {
        if (!(error instanceof UnsupportedEndpointError)) return readLocal(bookmarksKey, [])
        server = []
      }
      try { return await withBookmarkLock(() => {
        if (hasLocal(bookmarksKey) && !hasLocal(bookmarkPendingKey)) return readLocal(bookmarksKey, [])
        const changes = readLocal<BookmarkChanges>(bookmarkPendingKey, {})
        const merged = server.filter(id => changes[String(id)]?.saved !== false)
        for (const change of Object.values(changes)) if (change.saved && !merged.some(id => String(id) === String(change.id))) merged.push(change.id)
        if (writeLocal(bookmarksKey, merged)) removeLocal(bookmarkPendingKey)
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
  jobs: (filters?: { includeNational?: boolean; categories?: string[] }) => { const query = new URLSearchParams(); if (filters?.includeNational !== undefined) query.set('includeNational', String(filters.includeNational)); filters?.categories?.forEach(category => query.append('category', category)); const suffix = query.toString(); return request<ApiJob[]>(`/jobs${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' }).then(jobs => { const mapped = jobs.map(mapJob); mergeSavedJobs(mapped); return mapped }) },
  jobDetail: (id: string | number): Promise<Job> => request<ApiJob>(`/jobs/${encodeURIComponent(id)}`).then(mapJob),
  mergeSavedJobs,
  meta: () => request<ApiMeta>('/meta').then(mapMeta),
  bookmarks: async (): Promise<(string | number)[] | { bookmarks: (string | number)[] }> => migrateBookmarks(),
  saveBookmark: (id: string | number, job?: Job) => mutateBookmark(id, true, job),
  removeBookmark: (id: string | number) => mutateBookmark(id, false),
  profile: async (): Promise<Profile | null> => { const p = await migrate<(Profile & { name?: string }) | null>(profileKey, null, async () => { const p = await request<ApiProfile | null>('/profile', undefined, true); return p ? { ...(p.name ? { name: p.name } : {}), homeState: p.homeState, preferredCenters: p.preferredCenters, age: p.age ?? '', qualification: p.qualification ?? '', targetExams: p.targetCategories } : null }); return p && (p.name?.trim() || p.homeState?.trim() || p.age || p.qualification?.trim() || p.preferredCenters?.length || p.targetExams?.length) ? p : null },
  saveProfile: async (profile: Profile) => { localStorage.setItem(profileKey, JSON.stringify(profile)) },
  sync: async (): Promise<SyncResult> => { if (!import.meta.env.VITE_CF_DEPLOY) return request<SyncResult>('/sync', json('POST', { bookmarkedIds: readLocal<(string | number)[]>(bookmarksKey, []) })); const [jobs, meta] = await Promise.all([request<ApiJob[]>('/jobs', { cache: 'no-store' }), request<ApiMeta>('/meta')]); return { jobs, portalStatuses: meta.portalStatuses } },
}
