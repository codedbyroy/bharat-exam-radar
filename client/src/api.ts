import type { Job, Meta, Profile } from './types'
async function request<T>(path: string, options?: RequestInit): Promise<T> { const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); if (!response.ok) throw new Error(`${response.status} ${response.statusText}`); if (response.status === 204) return undefined as T; return response.json() as Promise<T> }
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
export const api = {
  jobs: () => request<Job[] | { jobs: Job[] }>('/jobs'),
  meta: () => request<Meta>('/meta'),
  bookmarks: () => request<(string | number)[] | { bookmarks: (string | number)[] }>('/bookmarks'),
  saveBookmark: (id: string | number) => request<unknown>('/bookmarks', json('POST', { jobId: id })),
  removeBookmark: (id: string | number) => request<unknown>(`/bookmarks/${encodeURIComponent(id)}`, json('DELETE')),
  profile: () => request<Profile | { profile: Profile | null } | null>('/profile'),
  saveProfile: (profile: Profile) => request<unknown>('/profile', json('PUT', profile)),
  sync: () => request<unknown>('/sync', json('POST')),
}
