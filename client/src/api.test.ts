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

it('persists defaults when endpoints fail', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, status: 404, statusText: 'Not Found' }).mockRejectedValueOnce(new Error('worker failure'))
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.bookmarks()).toEqual([])
  expect(await api.profile()).toEqual(emptyProfile)
  expect(JSON.parse(values.get('bharat-exam-radar:bookmarks')!)).toEqual([])
  expect(JSON.parse(values.get('bharat-exam-radar:profile')!)).toEqual(emptyProfile)
  await api.bookmarks(); await api.profile()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
