import type { Job, Meta, Profile, ApiJob, ApiMeta, SyncResult } from './types'
async function request<T>(path: string, options?: RequestInit): Promise<T> { const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); if (!response.ok) throw new Error(`${response.status} ${response.statusText}`); if (response.status === 204) return undefined as T; return response.json() as Promise<T> }
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const mapJob = (j: ApiJob): Job => ({ ...j, enrichedAt: j.enrichedAt, level: j.level === 'national' ? 'National' : 'State', state: j.state, status: j.status, publishedAt: j.postedAt, description: j.summary })
const mapMeta = (m: ApiMeta): Meta => ({ examCenters: m.examCenters, trending: m.trending, kpis: m.kpis, portals: m.portalStatuses.map(p => ({ name: p.name, status: p.status, lastSynced: p.lastSyncedAt, error: p.error, fetchedCount: p.fetchedCount })), statesCovered: m.states.length, portalsSynced: m.portalStatuses.filter(p => p.status === 'ok').length })
const readLocal = <T>(key: string, fallback: T): T => { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback } }
const bookmarksKey = 'bharat-exam-radar:bookmarks', profileKey = 'bharat-exam-radar:profile'
export const api = {
  jobs: (filters?: { includeNational?: boolean; categories?: string[] }) => { const query = new URLSearchParams(); if (filters?.includeNational !== undefined) query.set('includeNational', String(filters.includeNational)); filters?.categories?.forEach(category => query.append('category', category)); const suffix = query.toString(); return request<ApiJob[]>(`/jobs${suffix ? `?${suffix}` : ''}`).then(jobs => jobs.map(mapJob)) },
  jobDetail: (id: string | number): Promise<Job> => request<ApiJob>(`/jobs/${encodeURIComponent(id)}`).then(mapJob),
  meta: () => request<ApiMeta>('/meta').then(mapMeta),
  bookmarks: async (): Promise<(string | number)[] | { bookmarks: (string | number)[] }> => readLocal<(string | number)[]>(bookmarksKey, []),
  saveBookmark: async (id: string | number) => { const saved = readLocal<(string | number)[]>(bookmarksKey, []); if (!saved.some(value => String(value) === String(id))) saved.push(id); localStorage.setItem(bookmarksKey, JSON.stringify(saved)) },
  removeBookmark: async (id: string | number) => { const saved = readLocal<(string | number)[]>(bookmarksKey, []).filter(value => String(value) !== String(id)); localStorage.setItem(bookmarksKey, JSON.stringify(saved)) },
  profile: async () => readLocal<Profile | null>(profileKey, null),
  saveProfile: async (profile: Profile) => { localStorage.setItem(profileKey, JSON.stringify(profile)) },
  sync: async (): Promise<SyncResult> => { if (!import.meta.env.VITE_CF_DEPLOY) return request<SyncResult>('/sync', json('POST')); const [jobs, meta] = await Promise.all([request<ApiJob[]>('/jobs'), request<ApiMeta>('/meta')]); return { jobs, portalStatuses: meta.portalStatuses } },
}
