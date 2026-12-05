import type { Job, Meta, Profile, ApiJob, ApiMeta, ApiProfile, SyncResult } from './types'
async function request<T>(path: string, options?: RequestInit): Promise<T> { const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); if (!response.ok) throw new Error(`${response.status} ${response.statusText}`); if (response.status === 204) return undefined as T; return response.json() as Promise<T> }
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const mapJob = (j: ApiJob): Job => ({ ...j, enrichedAt: j.enrichedAt, level: j.level === 'national' ? 'National' : 'State', state: j.state, status: j.status, publishedAt: j.postedAt, description: j.summary })
const mapProfile = (p: ApiProfile): Profile => ({ homeState: p.homeState, preferredCenters: p.preferredCenters, age: p.age ?? '', qualification: p.qualification ?? '', targetExams: p.targetCategories })
const mapMeta = (m: ApiMeta): Meta => ({ examCenters: m.examCenters, trending: m.trending, kpis: m.kpis, portals: m.portalStatuses.map(p => ({ name: p.name, status: p.status, lastSynced: p.lastSyncedAt, error: p.error, fetchedCount: p.fetchedCount })), statesCovered: m.states.length, portalsSynced: m.portalStatuses.filter(p => p.status === 'ok').length })
export const api = {
  jobs: (filters?: { includeNational?: boolean; categories?: string[] }) => { const query = new URLSearchParams(); if (filters?.includeNational !== undefined) query.set('includeNational', String(filters.includeNational)); filters?.categories?.forEach(category => query.append('category', category)); const suffix = query.toString(); return request<ApiJob[]>(`/jobs${suffix ? `?${suffix}` : ''}`).then(jobs => jobs.map(mapJob)) },
  jobDetail: (id: string | number): Promise<Job> => request<ApiJob>(`/jobs/${encodeURIComponent(id)}`).then(mapJob),
  meta: () => request<ApiMeta>('/meta').then(mapMeta),
  bookmarks: () => request<(string | number)[] | { bookmarks: (string | number)[] }>('/bookmarks'),
  saveBookmark: (id: string | number) => request<unknown>('/bookmarks', json('POST', { id })),
  removeBookmark: (id: string | number) => request<unknown>(`/bookmarks/${encodeURIComponent(id)}`, json('DELETE')),
  profile: () => request<ApiProfile | null>('/profile').then(p => p ? mapProfile(p) : null),
  saveProfile: (profile: Profile) => request<unknown>('/profile', json('PUT', { homeState: profile.homeState, preferredCenters: profile.preferredCenters, targetCategories: profile.targetExams, ...(profile.age === '' ? {} : { age: profile.age }), ...(profile.qualification ? { qualification: profile.qualification } : {}) })),
  sync: () => request<SyncResult>('/sync', json('POST')),
}
