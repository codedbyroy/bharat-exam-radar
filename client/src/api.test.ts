import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from './api'
import { emptyProfile } from './types'

const values = new Map<string, string>()
const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) }
beforeEach(() => { values.clear(); vi.stubGlobal('localStorage', storage) })
afterEach(() => vi.unstubAllGlobals())

it('migrates server data once and reads persisted values', async () => {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith('/bookmarks') ? ['job-1'] : { homeState: 'Bihar', preferredCenters: ['Patna'], targetCategories: ['SSC'], age: 25, qualification: 'Graduate' } }))
  vi.stubGlobal('fetch', fetchMock)
  expect(await Promise.all([api.bookmarks(), api.bookmarks()])).toEqual([['job-1'], ['job-1']])
  const profile = { homeState: 'Bihar', preferredCenters: ['Patna'], targetExams: ['SSC'], age: 25, qualification: 'Graduate' }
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
  expect(await api.profile()).toEqual(emptyProfile)
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual([])
  expect(JSON.parse(values.get('bharat-exam-radar:profile')!)).toEqual(emptyProfile)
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
  expect(await api.profile()).toEqual(emptyProfile)
  expect(values.size).toBe(0)
  expect(await api.bookmarks()).toEqual(['job-1'])
  expect(await api.profile()).toMatchObject({ homeState: 'Bihar' })
  expect(values.size).toBe(2)
})

it.each([{ status: 200, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }) }, { status: 204 }])('persists defaults for HTML or empty responses', async response => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, ...response })
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.bookmarks()).toEqual([])
  expect(await api.profile()).toEqual(emptyProfile)
  expect(values.size).toBe(2)
  await api.bookmarks(); await api.profile()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('persists valid empty JSON responses', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith('/bookmarks') ? [] : { homeState: '', preferredCenters: [], targetCategories: [] } })))
  await api.bookmarks(); await api.profile()
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual([])
  expect(values.has('bharat-exam-radar:profile')).toBe(true)
})
