import { noticeSummary } from './components/summary'
import { formatStatus } from './components/format'
import { describe, expect, it, vi } from 'vitest'
import { api } from './api'
import { parseHTML } from 'linkedom'
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ProfileModal } from './components/ProfileModal'
import { renderToStaticMarkup } from 'react-dom/server'
import App, { eligibilityMatches, badgeEligibilityMatches, matchesProfile, findTrendingJob, updateJob, uniqueJobs } from './App'
import { JobCard } from './components/JobCard'
import { JobDetailModal, destinationLabel, hasDistinctOfficialLink, loadCurrentDetail } from './components/JobDetailModal'
import { SyncStatusBar } from './components/SyncStatusBar'
import { emptyProfile, type Job, type Profile } from './types'

const job: Job = { id: '1', title: 'Exam notice', organization: 'Board', category: 'SSC', qualification: [], minAge: 0, maxAge: 0, state: 'All India', notificationUrl: 'https://example.org/notice', applyUrl: 'https://example.org/notice' }

it('keeps manual state filters while the profile loads and resets national exclusion when cleared', async () => {
 const { window, document } = parseHTML('<html><body><div id="app"></div></body></html>')
 const replaceState = vi.fn()
 vi.stubGlobal('window', window)
 vi.stubGlobal('location', new URL('https://example.org/?state=Delhi&includeNational=false'))
 vi.stubGlobal('history', { replaceState })
 vi.stubGlobal('document', document)
 vi.stubGlobal('localStorage', { getItem: () => 'en' })
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
 let resolveProfile!: (profile: Profile) => void
 const profile = new Promise<Profile>(resolve => { resolveProfile = resolve })
 vi.spyOn(api, 'profile').mockReturnValue(profile)
 vi.spyOn(api, 'meta').mockReturnValue(new Promise(() => {}))
 vi.spyOn(api, 'jobs').mockResolvedValue([])
 vi.spyOn(api, 'bookmarks').mockResolvedValue([])
 vi.spyOn(api, 'savedJobs').mockResolvedValue([])
 vi.spyOn(api, 'mergeSavedJobs').mockResolvedValue([])
 const container = document.getElementById('app')!
 const root = createRoot(container)
 const click = (element: Element) => act(async () => {
  element.dispatchEvent(new window.Event('click', { bubbles: true }))
 })

 try {
  await act(async () => root.render(createElement(App)))
  const myState = container.querySelectorAll<HTMLButtonElement>('.scope-switcher button')[1]
  const mobileMyState = container.querySelector('.mobile-scope-picker option[value="state"]')!
  const picker = container.querySelector<HTMLSelectElement>('#quick-state')!
  const rajasthan = Array.from(container.querySelectorAll('.instant-picker-options button'))
   .find(button => button.textContent === 'Rajasthan')!
  expect(myState.disabled).toBe(true)
  expect(mobileMyState.hasAttribute('disabled')).toBe(true)
  await click(rajasthan)
  expect(picker.value).toBe('Rajasthan')

  await act(async () => resolveProfile({ ...emptyProfile, homeState: 'Bihar' }))
  expect(myState.disabled).toBe(false)
  expect(mobileMyState.hasAttribute('disabled')).toBe(false)
  expect(picker.value).toBe('Rajasthan')

  expect(container.querySelector('.active-filters')?.textContent).toContain('Exclude All-India exams')
  await act(async () => {
   picker.options[0].selected = true
   picker.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  expect(picker.value).toBe('')
  expect(container.querySelector('.active-filters')).toBeNull()
  expect(replaceState).toHaveBeenLastCalledWith(null, '', '/')

  document.getElementById('opportunities')!.scrollIntoView = vi.fn()
  await click(myState)
  expect(picker.value).toBe('Bihar')
 } finally {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
 }
})

describe('notice presentation', () => {
 it('renders sanitized links and mobile layout classes in the modal', () => {
  const html = renderToStaticMarkup(createElement(JobDetailModal, {
   job: {
    ...job,
    title: '<script>unsafe</script>',
    applyUrl: 'https://alice:secret@example.org/notice',
    sourceUrl: 'http://127.0.0.1:3001/notice',
    officialSiteUrl: 'javascript:alert(1)',
   },
   close: () => {},
   bookmarked: false,
   onBookmark: () => {},
  }))

  expect(html).toContain('role="dialog"')
  expect(html).toContain('aria-modal="true"')
  expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;')
  expect(html).not.toContain('<script>')
  for (const modifier of ['detail-modal--responsive', 'detail-modal__tabs', 'detail-modal__actions']) {
   expect(html).toContain(modifier)
  }
  expect(html).not.toContain('alice:secret@example.org')
  expect(html).not.toContain('127.0.0.1')
  expect(html).not.toContain('Apply on example.org')
  expect(html).not.toContain('alice')
  expect(html).not.toContain('secret')
 })

 it('formats syllabus status', () => { expect(formatStatus('syllabus')).toBe('Syllabus') })
 it('includes unknown eligibility in personalised results', () => {
  expect(eligibilityMatches(job, 'Graduate', '')).toBe(true)
  expect(eligibilityMatches(job, '', 25)).toBe(true)
  expect(matchesProfile(job, { ...emptyProfile, age: 25 })).toBe(true)
  expect(matchesProfile({ ...job, minAge: 18, maxAge: 30 }, { ...emptyProfile, age: 25 })).toBe(true)
 })
 it('shows eligibility match only when explicitly supplied', () => {
  const eligible = { ...job, qualification: ['Graduate'], minAge: 18, maxAge: 30 }
  const render = (eligibilityMatch: boolean) => renderToStaticMarkup(createElement(JobCard, { job: eligible, eligibilityMatch, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
  expect(render(false)).not.toContain('Eligibility: Matches your preferences')
  expect(render(badgeEligibilityMatches(eligible, 'Graduate', 25))).toContain('Eligibility: Matches your preferences')
  expect(render(badgeEligibilityMatches(eligible, 'Graduate', 35))).not.toContain('Eligibility: Matches your preferences')
  expect(render(badgeEligibilityMatches(eligible, 'Graduate', ''))).not.toContain('Eligibility: Matches your preferences')
  expect(render(badgeEligibilityMatches(eligible, '', 25))).not.toContain('Eligibility: Matches your preferences')
  expect(render(badgeEligibilityMatches({ ...eligible, qualification: [] }, 'Graduate', 25))).not.toContain('Eligibility: Matches your preferences')
  expect(render(badgeEligibilityMatches({ ...eligible, maxAge: 0 }, 'Graduate', 25))).not.toContain('Eligibility: Matches your preferences')
  expect(badgeEligibilityMatches(job, 'Graduate', '')).toBe(false)
 })
 it('hides missing details and displays distinct link actions', () => {
  const card = renderToStaticMarkup(createElement(JobCard, { job, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
  const detail = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, applyUrl: 'https://example.org/apply' }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  expect(card).toContain('Location: All India')
  expect(card).toContain('Eligibility: Check notice')
  expect(card).toContain('Check notice')
  expect(detail).not.toContain('Unknown')
  expect(card).not.toContain('% MATCH')
  expect(detail).not.toContain('Unverified lead')
  const dated = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, importantDates: [{ label: 'Exam date', date: '2026-12-31' }] }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  expect(dated).toContain('Exam date')
  const enriched = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, advtNo: 'A/1', salary: '₹20,000', applyMode: 'Online', fees: [{ label: 'General', value: '₹100' }] }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  for (const value of ['Quick snapshot', 'A/1', '₹20,000', 'Online', '₹100']) expect(enriched).toContain(value)
  expect(dated).not.toContain('Last date to apply')
  expect(dated).toContain('31 Dec 2026')
  expect(detail).toContain('Notification PDF on example.org')
  expect(detail).toContain('Apply on example.org')
  expect(renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, applyUrl: 'https://example.org/apply' }, close: () => {}, bookmarked: false, onBookmark: () => {} }))).toContain('Apply on example.org')
 })
 it('deduplicates only matching exam dates', () => {
  const html = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, examDate: '2026-12-31', importantDates: [{ label: 'Tier 1 Exam Date', date: '2026-12-31T00:00:00Z' }, { label: 'Tier 2 Exam Date', date: '2027-01-15' }] }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  expect(html).not.toContain('Tier 1 Exam Date')
  expect(html).toContain('Tier 2 Exam Date')
  expect(html).toContain('15 Jan 2027')
  expect(html.match(/31 Dec 2026/g)).toHaveLength(1)
 })
 it('omits the trailing last date only when a matching important date exists', () => {
  const render = (importantDates: NonNullable<Job['importantDates']>) => renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, lastDate: '2026-12-31', importantDates }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  const duplicate = render([{ label: 'LAST DATE for applications', date: '2026-12-31T00:00:00Z' }])
  expect(duplicate).toContain('LAST DATE for applications')
  expect(duplicate).not.toContain('Last date to apply')
  expect(render([{ label: 'Last date', date: '2026-12-30' }])).toContain('Last date to apply')
  expect(render([{ label: 'Exam date', date: '2026-12-31' }])).toContain('Last date to apply')
  expect(render([])).toContain('Last date to apply')
 })
 it('keeps the source notice alongside official links on a distinct hostname', () => {
  const render = (sourceUrl: string) => renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, sourceUrl, applyUrl: 'https://official.gov/apply', notificationUrl: 'https://official.gov/notice.pdf', officialSiteUrl: 'https://official.gov/' }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  const html = render('https://source.example/notice')
  expect(html).toContain('href="https://source.example/notice"')
  expect(html).toContain('View notice on source.example')
  expect(html).toContain('href="https://official.gov/notice.pdf"')
  for (const label of ['Apply on official.gov', 'Notification PDF on official.gov', 'Official site on official.gov']) expect(html).toContain(label)
  expect(render('https://official.gov/other')).toContain('View notice on official.gov')
  expect(render('https://official.gov/apply')).toContain('Apply on official.gov')
  expect(render('https://official.gov/apply')).not.toContain('View notice on official.gov')
 })
 it('retains the source notice without a valid distinct notification hostname', () => {
  for (const notificationUrl of [undefined, '', 'invalid', 'ftp://official.gov/notice', 'https://source.example/other']) {
   const html = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, sourceUrl: 'https://source.example/notice', notificationUrl, applyUrl: 'https://official.gov/apply', officialSiteUrl: 'https://official.gov/' }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
   expect(html).toContain('View notice on source.example')
  }
 })
 it('distinguishes failed syncs and displays last successful sync', () => {
  const html = renderToStaticMarkup(createElement(SyncStatusBar, { meta: { portals: [ { name: 'A', status: 'cached', error: 'failed', lastSynced: '2026-01-01T00:00:00Z' }, { name: 'B', status: 'error' }, { name: 'C', status: 'cached' } ] }, sync: () => {}, syncing: false }))
  expect(html).toContain('Sync failed; retained results shown')
  expect(html).toContain('Sync failed; no cached results')
  expect(html).toContain('Last successful sync:')
  expect(html).toContain('Not synced yet')
  expect(html).toContain('Retained listings may be stale')
  expect(html).toMatch(/<details class="portals"><summary>Portal sync status<\/summary>.*Retained listings may be stale.*<\/details>/)
  expect(html).not.toMatch(/<details[^>]*\sopen(?:=|>)/)
  expect(html).toContain('B · Last successful sync: Never')
  expect(html).not.toContain('online')
 })
})


it('loads and maps enriched job details', async () => {
 const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: 'a/b', title: 'Notice', organization: 'Board', level: 'national', state: 'All India', category: 'SSC', status: 'active', importantDates: [{ label: 'Exam', date: '2026-12-31' }], fees: [{ label: 'General', value: '100' }], salary: '20000', advtNo: 'A1', applyMode: 'Online' }) })
 vi.stubGlobal('fetch', fetchMock)
 try {
  const detail = await api.jobDetail('a/b')
  expect(fetchMock).toHaveBeenCalledWith('/api/jobs/a%2Fb', expect.any(Object))
  expect(detail).toMatchObject({ level: 'National', status: 'active', salary: '20000', advtNo: 'A1', applyMode: 'Online', importantDates: [{ label: 'Exam', date: '2026-12-31' }], fees: [{ label: 'General', value: '100' }] })
 } finally { vi.unstubAllGlobals() }
})

it('labels aggregator and official destinations safely', () => {
 expect(destinationLabel('https://www.freejobalert.com/notice', 'Apply')).toBe('View notice on www.freejobalert.com')
 expect(destinationLabel('https://ibpsreg.ibps.in/apply', 'Apply')).toBe('Apply on ibpsreg.ibps.in')
 expect(destinationLabel('javascript:alert(1)', 'Apply')).toBe('')
 expect(destinationLabel('http://LOCALHOST.:8080/notice', 'Apply')).toBe('')
 expect(destinationLabel('http://127.1/notice', 'Apply')).toBe('')
 expect(destinationLabel('https://alice:secret@example.org/notice', 'Apply')).toBe('')
})

it('syncs enriched details to the grid and matches trending source URLs', () => {
 const original = { ...job, sourceUrl: 'https://example.org/notice/' }
 const updated = { ...original, enrichedAt: '2026-12-06', vacancies: 42, qualification: ['Graduate'], lastDate: '2027-01-01', description: 'First sentence. Second sentence.' }
 const jobs = updateJob([original], updated)
 expect(findTrendingJob(jobs, { title: 'Different title', url: 'https://EXAMPLE.org/notice#top' })).toEqual(updated)
 expect(findTrendingJob(jobs, { title: 'Exam notice', url: 'https://example.org/other' })).toBeUndefined()
 const card = renderToStaticMarkup(createElement(JobCard, { job: jobs[0], bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
 expect(card).toContain('42 vacancies')
 expect(card).toContain('Eligibility: Graduate')
 expect(card).not.toContain('First sentence. Second sentence.')
 const detail = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...updated, publishedAt: '2026-12-01', examDate: '2027-02-01' }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
 for (const value of ['Vacancies', 'Qualification', 'Posted Date', 'Exam Date', '01 Feb 2027', 'Graduate', 'First sentence. Second sentence.']) expect(detail).toContain(value)
})

it('discards a detail response that resolves after sync', async () => {
 let resolve!: (value: Job) => void
 const pending = new Promise<Job>(done => { resolve = done })
 const request = vi.spyOn(api, 'jobDetail').mockReturnValue(pending)
 let generation = 0
 const detail = loadCurrentDetail(job, generation, () => generation)
 generation++
 const synced = { ...job, title: 'Fresh sync', dateModified: '2026-12-07' }
 resolve({ ...job, title: 'Stale detail' })
 const result = await detail
 expect(result).toBeUndefined()
 expect(result ? updateJob([synced], result) : [synced]).toEqual([synced])
 request.mockRestore()
})

 it('keeps only the first job for each string-equivalent ID', () => {
  const jobs = [{ id: 1 }, { id: '1' }, { id: '2' }] as Job[]
  expect(uniqueJobs(jobs)).toEqual([jobs[0], jobs[2]])
 })

 it('keeps abbreviations and initials within the first two sentences', () => {
  for (const abbreviation of ['B.Tech', 'B.Sc', 'B.E', 'M.Sc', 'M.Tech', 'B.Com', 'B.A', 'Dr.', 'Rs.', 'No.', 'Govt.', 'V. M. M. C.']) {
   expect(noticeSummary(`Applicants with ${abbreviation} qualify. Apply now! Third sentence.`)).toBe(`Applicants with ${abbreviation} qualify. Apply now!`)
  }
 })

it.each([
 'http://127.0.0.0/',
 'http://127.255.255.255:3001/',
 'http://127.1/',
 'http://[::1]/',
 'http://[0:0:0:0:0:0:0:1]/',
 'http://::1/',
 'http://[::ffff:127.0.0.1]/',
 'https://[::FFFF:7FFF:FFFF]/',
 'https://Nested.App.LOCALHOST.:443/',
])('rejects local notice links (%s)', url => {
 expect(destinationLabel(url, 'Apply')).toBe('')
 expect(hasDistinctOfficialLink('https://source.example/notice', [url])).toBe(false)
})

it.each([
 ['http://128.0.0.1/', '128.0.0.1'],
 ['http://[::ffff:128.0.0.1]/', '[::ffff:8000:1]'],
 ['https://127.example/', '127.example'],
 ['https://app.localhost.example/', 'app.localhost.example'],
])('allows other notice hosts (%s)', (url, hostname) => {
 expect(destinationLabel(url, 'Apply')).toBe(`Apply on ${hostname}`)
})

it('detects valid official links on a different hostname', () => {
 const source = 'https://source.example/notice'
 expect(hasDistinctOfficialLink(source, ['https://SOURCE.example/other', 'javascript://other.example', 'http://127.0.0.1', 'http://localhost', 'invalid'])).toBe(false)
 expect(hasDistinctOfficialLink(source, ['https://source.example/other', 'http://official.gov/apply'])).toBe(true)
 expect(hasDistinctOfficialLink(source, [])).toBe(false)
 expect(hasDistinctOfficialLink('invalid', ['https://official.gov'])).toBe(false)
})

import { isSafeHttpUrl } from './data/roadmaps'

it('rejects credentials in notice links', () => {
 expect(destinationLabel('https://user:pass@evil.example/x', 'Apply')).toBe('')
 expect(hasDistinctOfficialLink('https://src.example/n', ['https://user:pass@evil.example/x'])).toBe(false)
})

it.each([
 'http://10.0.0.1/',
 'http://172.16.0.1/',
 'http://192.168.0.5/',
 'http://169.254.169.254/latest',
 'http://0.0.0.0/',
 'http://[fd00::1]/',
 'http://[fe80::1]/',
 'http://[::ffff:192.168.0.5]/',
])('rejects private and link-local URLs (%s)', url => {
 expect(isSafeHttpUrl(url)).toBeUndefined()
})

it.each(['http://172.32.0.1/', 'http://128.0.0.1/'])('allows public IPv4 URLs (%s)', url => {
 expect(isSafeHttpUrl(url)?.href).toBe(url)
})

it('normalizes the hostname to lowercase', () => {
 expect(isSafeHttpUrl('https://SSC.gov.in/x')?.hostname).toBe('ssc.gov.in')
})

it('locks background scroll while ProfileModal is mounted and restores it on unmount', () => {
  const { window, document } = parseHTML('<html><body><main></main></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('HTMLElement', window.HTMLElement)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

  document.body.style.overflow = 'scroll'
  const previousOverflow = document.body.style.overflow
  const root = createRoot(document.querySelector('main')!)
  try {
    act(() => root.render(createElement(StrictMode, null, createElement(ProfileModal, {
      profile: emptyProfile,
      close: vi.fn(),
      save: vi.fn(),
    }))))
    expect(document.body.style.overflow).toBe('hidden')
  } finally {
    try {
      act(() => root.unmount())
    } finally {
      vi.unstubAllGlobals()
    }
  }
  expect(document.body.style.overflow).toBe(previousOverflow)
})

import {
  applyProgressToggle, examCatalog, examIdFor, itemIdFor, loadProgress,
  planForJob, readiness, roadmapForExamId, roadmaps, saveProgress, STUDY_PROGRESS_KEY,
} from './data/roadmaps'

describe('W1 study planning', () => {
 const now = Date.parse('2026-01-01T00:00:00Z')
 const flagshipJob = { ...job, title: 'SSC CHSL 2026 Recruitment' }
 const plan = (dates: Partial<Job> = {}) => planForJob({ ...flagshipJob, ...dates }, now)

 it('a. keeps the five legacy roadmaps at the start of the thirteen-exam catalog', () => {
  expect(roadmaps.map(roadmap => roadmap.name)).toEqual(['SSC CGL', 'UPSC CSE', 'IBPS PO', 'BPSC', 'RRB NTPC'])
  expect(examCatalog.slice(0, 5)).toEqual(roadmaps)
  expect(examCatalog).toHaveLength(13)
 })

 it('b. gives flagship topics concrete syllabus, weights, difficulty and safe search links', () => {
  const flagships = examCatalog.slice(5)
  expect(new Set(flagships.map(roadmap => roadmap.id)).size).toBe(8)
  for (const roadmap of flagships) {
   expect(roadmap.aliases!.length).toBeGreaterThanOrEqual(2)
   expect(roadmap.stages.length).toBeGreaterThanOrEqual(2)
   for (const stage of roadmap.stages) for (const subject of stage.subjects) for (const topic of subject.topics) {
    expect(topic.syllabusItems).toHaveLength(4)
    expect(topic.weightage).toBeGreaterThanOrEqual(1)
    expect(topic.weightage).toBeLessThanOrEqual(100)
    expect(['foundation', 'moderate', 'advanced']).toContain(topic.difficulty)
    expect(topic.pyqYears?.[0].url).toMatch(/^https:\/\/www\.google\.com\/search\?q=/)
    expect(topic.youtubePlaylists[0].url).toMatch(/^https:\/\/www\.youtube\.com\/results\?search_query=/)
    for (const { url } of [...topic.pyqYears!, ...topic.pyqLinks, ...topic.youtubePlaylists]) expect(isSafeHttpUrl(url)).toBeDefined()
   }
  }
 })

 it('c. resolves aliases and legacy IDs', () => {
  expect(examIdFor({ ...job, title: 'Central Teacher Eligibility Test, December' })).toBe('ctet')
  expect(roadmapForExamId('ssc-cgl')).toBe(roadmaps[0])
  expect(roadmapForExamId('missing')).toBeUndefined()
 })

 it('d. uses the longest title match', () => {
  expect(examIdFor({ ...job, title: 'CTET and Combined Higher Secondary Level' })).toBe('ssc-chsl')
 })

 it('e. requires title word boundaries and ignores organization', () => {
  expect(examIdFor({ ...job, title: 'XCTET', organization: 'CTET' })).toBe('custom:ssc:xctet')
 })

 it('f. cleans custom IDs and falls back to general', () => {
  expect(examIdFor({ ...job, title: 'Lab Assistant Recruitment 2026', category: 'State Govt' })).toBe('custom:state-govt:lab-assistant')
  expect(examIdFor({ ...job, title: '2026', category: '' })).toBe('custom:general:general')
 })

 it('g. prefers the exam date and falls back to the application deadline', () => {
  expect(plan({ examDate: '2026-02-01', lastDate: '2026-01-03' }).targetSource).toBe('exam')
  expect(plan({ examDate: 'unknown', lastDate: '2026-01-03' }).targetSource).toBe('deadline')
 })

 it('h. uses a 56-day standard fallback', () => {
  expect(plan()).toMatchObject({ mode: 'standard', targetSource: 'default', totalWeeks: 8, targetDate: '2026-02-26' })
 })

 it('i. handles a past exam before the future deadline', () => {
  const result = plan({ examDate: '2025-12-31', lastDate: '2026-02-01' })
  expect(result).toMatchObject({ mode: 'past', targetSource: 'nextCycle', totalWeeks: 4 })
  expect(result.phases.map(phase => phase.name)).toEqual(['Revision', 'Mocks'])
 })

 it('j. uses IST midnight for date comparisons', () => {
  const result = planForJob({ ...flagshipJob, examDate: '2026-01-02' }, Date.parse('2026-01-01T18:30:00Z'))
  expect(result).toMatchObject({ mode: 'sprint', daysLeftRaw: 0 })
  expect(result.phases[0].startDate).toBe('2026-01-02')
 })

 it('k. uses the sprint template at four weeks', () => {
  expect(plan({ examDate: '2026-01-29' }).phases.map(({ name, weeks }) => [name, weeks]))
   .toEqual([['PYQ', 1], ['Mocks', 1], ['Revision', 2]])
 })

 it('l. switches from standard to long after twelve weeks', () => {
  expect(plan({ examDate: '2026-03-26' }).mode).toBe('standard')
  const result = plan({ examDate: '2026-03-27' })
  expect(result.mode).toBe('long')
  expect(result.phases.map(phase => phase.weeks)).toEqual([5, 3, 2, 3])
 })

 it('m. reconciles phase weeks and the final date even for near targets', () => {
  for (const examDate of ['2026-01-01', '2026-01-08', '2026-02-01', '2026-06-01']) {
   const result = plan({ examDate })
   expect(result.phases.reduce((sum, phase) => sum + phase.weeks, 0)).toBe(result.totalWeeks)
   expect(result.phases[result.phases.length - 1].endDate).toBe(result.targetDate)
   expect(result.phases.every(phase => phase.weeks >= 1)).toBe(true)
  }
 })

 it('n. allocates topics by weight and uses supplied or fallback stage names', () => {
  const result = plan({ selectionProcess: ['Written', 'Typing'] })
  expect(result.phases[0].topicIds).toEqual([itemIdFor('Tier I', 'Quantitative Aptitude', 'Arithmetic')])
  expect(result.phases[1].topicIds).toEqual([itemIdFor('Tier II', 'Computer and Skills', 'Computer literacy and typing')])
  expect(result.phases.flatMap(phase => phase.stageNames)).toEqual(['Written', 'Typing'])
  expect(plan().phases.flatMap(phase => phase.stageNames)).toEqual(['Tier I', 'Tier II'])
 })

 it('o. generates collision-free path IDs and toggles progress immutably', () => {
  const id = itemIdFor('a:b', 'c')
  expect(id).not.toBe(itemIdFor('a', 'b:c'))
  const original = { exam: { [id]: true }, other: { item: true } }
  expect(applyProgressToggle(original, 'exam', id, false)).toEqual({ exam: { [id]: false }, other: { item: true } })
  expect(original.exam[id]).toBe(true)
 })

 it('p. round-trips progress and tolerates broken or unavailable storage', () => {
  const progress = { exam: { item: true } }
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
   getItem: (key: string) => storage.get(key),
   setItem: (key: string, value: string) => storage.set(key, value),
  })
  try {
   saveProgress(progress)
   expect(loadProgress()).toEqual(progress)
   storage.set(STUDY_PROGRESS_KEY, '{')
   expect(loadProgress()).toEqual({})
   vi.stubGlobal('localStorage', undefined)
   expect(loadProgress()).toEqual({})
   expect(() => saveProgress(progress)).not.toThrow()
  } finally {
   vi.unstubAllGlobals()
  }
 })

 it('q. counts completed syllabus items only in their assigned phase and exam', () => {
  const result = plan()
  const item = itemIdFor('Tier I', 'Quantitative Aptitude', 'Arithmetic', 'Percentages')
  const progress = { [result.examId]: { [item]: true }, other: { [item]: true } }
  expect(readiness(result, roadmapForExamId(result.examId)!, progress)).toEqual([
   { phaseId: 'foundation', done: 1, total: 4 },
   { phaseId: 'mastery', done: 0, total: 4 },
   { phaseId: 'pyq', done: 0, total: 0 },
   { phaseId: 'mocks', done: 0, total: 0 },
  ])
 })
})

describe('RoadmapHub study plan', () => {
 const now = Date.parse('2026-01-01T00:00:00Z')
 const activeJob: Job = { ...job, title: 'SSC CGL notice', examDate: '2026-02-12' }
 const props = { activeJob, now, onViewNotices: vi.fn() }

 it('renders a dated plan, stage tabs, readiness, and safe resource links on the server', async () => {
  const { default: RoadmapHub } = await import('./components/RoadmapHub')
  const html = renderToStaticMarkup(createElement(RoadmapHub, props))
  const { document } = parseHTML(`<html><body>${html}</body></html>`)
  expect(document.querySelector('.roadmap-hub')?.getAttribute('aria-label')).toBe('Exam preparation plan')
  expect(document.querySelector('.roadmap-chip-row button')?.textContent).toBe(activeJob.title)
  expect(document.querySelector('.roadmap-countdown')?.textContent).toContain('D-42')
  expect(document.querySelector('.roadmap-countdown')?.hasAttribute('aria-live')).toBe(false)
  expect(document.querySelector('div[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
  expect(document.querySelector('.roadmap-readiness [aria-live="polite"]')?.textContent).toMatch(/^0% ready · 0 of [1-9]\d* items$/)
  expect(document.querySelector('.roadmap-stepper[role="tablist"] [role="tab"][aria-selected="true"]')).not.toBeNull()
  expect(document.querySelectorAll('[role="tabpanel"]')).toHaveLength(1)
  expect(html).not.toContain('javascript:')
  const links = document.querySelectorAll('a')
  expect(links.length).toBeGreaterThan(0)
  for (const link of links) {
   expect(link.getAttribute('rel')?.split(/\s+/)).toContain('noreferrer')
   expect(link.getAttribute('target')).toBe('_blank')
  }
 })

 it.each([false, true])('updates readiness when setItem throws = %s', async throws => {
  const { default: RoadmapHub } = await import('./components/RoadmapHub')
  const { STUDY_PROGRESS_KEY } = await import('./data/roadmaps')
  const { window, document } = parseHTML('<html><body><main></main></body></html>')
  const storage = new Map<string, string>()
  const setItem = vi.fn((key: string, value: string) => {
   if (throws) throw new Error('Storage unavailable')
   storage.set(key, value)
  })
  vi.stubGlobal('window', window)
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn() }))
  vi.stubGlobal('document', document)
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

  const container = document.querySelector('main')!
  const ui = createElement(StrictMode, null, createElement(RoadmapHub, props))
  let root = createRoot(container)
  try {
   await act(async () => root.render(ui))
   const checkbox = container.querySelector('.roadmap-pill[role="checkbox"]')!
   expect(checkbox.getAttribute('aria-checked')).toBe('false')
   await act(async () => { checkbox.dispatchEvent(new window.Event('click', { bubbles: true })) })
   expect(Number(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'))).toBeGreaterThan(0)
   expect(container.querySelector('.roadmap-readiness p')?.textContent).toMatch(/· 1 of \d+ items/)
   expect(setItem.mock.calls.map(([key]) => key)).toEqual([STUDY_PROGRESS_KEY])
   expect(storage.has('bharat-exam-radar:prep-roadmap:v1')).toBe(false)

   if (!throws) {
    await act(async () => root.unmount())
    root = createRoot(container)
    await act(async () => root.render(ui))
    expect(container.querySelector('.roadmap-pill[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('.roadmap-readiness p')?.textContent).toMatch(/· 1 of \d+ items/)
   }
  } finally {
   await act(async () => {
    root.unmount()
    // Let Motion finish its queued layout work before removing the DOM globals.
   })
   vi.unstubAllGlobals()
  }
 })
})

describe('notice prep entry point', () => {
 const now = Date.parse('2026-06-01T12:00:00Z')
 const datedJob = { ...job, title: 'SSC exam notice', examDate: '2026-07-13', isSample: true }
 const props = { job: datedJob, now, close: vi.fn(), bookmarked: false, onBookmark: vi.fn() }
 const render = (notice: Job = datedJob) => renderToStaticMarkup(createElement(JobDetailModal, { ...props, job: notice }))

 it('shows the countdown and start button above the tabs with zero server readiness', () => {
  const { document } = parseHTML(render())
  const cta = document.querySelector('.prep-cta')
  expect(cta?.textContent).toContain('Prep plan · D-42 · 6 weeks left')
  expect(cta?.textContent).toContain('0% ready')
  expect(cta?.querySelector('button.primary-button')?.textContent).toBe('Start prep plan')
  expect(cta?.nextElementSibling?.getAttribute('role')).toBe('tablist')
  expect(cta?.closest('[role="tabpanel"]')).toBeNull()
 })

 it('passes the exact job to the roadmap callback', () => {
  const { window, document } = parseHTML('<html><body><main></main></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.querySelector('main')!
  const root = createRoot(container)
  const onOpenRoadmap = vi.fn()
  try {
   act(() => root.render(createElement(JobDetailModal, { ...props, onOpenRoadmap })))
   const button = container.querySelector('.prep-cta button')!
   act(() => button.dispatchEvent(new window.Event('click', { bubbles: true })))
   expect(onOpenRoadmap).toHaveBeenCalledTimes(1)
   expect(onOpenRoadmap.mock.calls[0][0]).toBe(datedJob)
  } finally {
   act(() => root.unmount())
   vi.unstubAllGlobals()
  }
 })

 it('renders without a roadmap callback or Unknown placeholders', () => {
  expect(() => render()).not.toThrow()
  expect(render()).not.toContain('Unknown')
 })

 it('shows a passed exam window without a countdown', () => {
  const { document } = parseHTML(render({ ...datedJob, examDate: '2026-05-01' }))
  const cta = document.querySelector('.prep-cta')?.textContent
  expect(cta).toContain('exam window passed')
  expect(cta).not.toContain('D-')
 })

 it('shows the eight-week default when dates are absent', () => {
  expect(render({ ...datedJob, examDate: undefined })).toContain('Prep plan · 8-week default')
 })

 it('keeps the existing roadmap action label exactly once', () => {
  const { document } = parseHTML(render())
  const buttons = Array.from(document.querySelectorAll('button'))
   .filter(button => button.textContent === 'Syllabus, PYQs & Roadmap')
  expect(buttons).toHaveLength(1)
  expect(buttons[0].closest('.detail-modal__actions')).not.toBeNull()
 })
})

describe('RoadmapHub stepper', () => {
 const props = {
  activeJob: { ...job, title: 'SSC CGL notice', examDate: '2026-02-12' },
  now: Date.parse('2026-01-01T00:00:00Z'),
  onViewNotices: vi.fn(),
 }

 it('server-renders stage tabs, dated readiness, and safe resource links', async () => {
  const { default: RoadmapHub } = await import('./components/RoadmapHub')
  const html = renderToStaticMarkup(createElement(RoadmapHub, props))
  const { document } = parseHTML(html)
  expect(document.querySelector('.roadmap-hub[aria-label="Exam preparation plan"] .roadmap-card__head')).not.toBeNull()
  expect(document.querySelector('.roadmap-countdown')?.textContent).toContain('D-42')
  expect(document.querySelector('div[role="progressbar"]')).not.toBeNull()
  expect(document.querySelector('a[target="_blank"][rel~="noreferrer"]')).not.toBeNull()
  expect(document.querySelector('.roadmap-hub')?.textContent).not.toMatch(/weightage|difficulty|unavailable|undefined|N\/A/i)
 })

 it('keeps stage, topic and checklist order and preserves progress IDs', async () => {
  const { examCatalog, graphNodesFor, itemIdFor } = await import('./data/roadmaps')
  const roadmap = examCatalog[0]
  const before = JSON.stringify(roadmap)
  const nodes = graphNodesFor(roadmap, 'test-exam')
  expect(nodes.map(node => node.name)).toEqual(roadmap.stages.map(stage => stage.name))
  roadmap.stages.forEach((stage, index) => {
   const topics = stage.subjects.flatMap(subject => subject.topics.map(topic => {
    const path = [stage.name, subject.name, topic.id ?? topic.name]
    return {
     id: itemIdFor(...path),
     subjectName: subject.name,
     topic,
     items: topic.syllabusItems.map(label => ({ id: itemIdFor(...path, label), label })),
    }
   }))
   expect(nodes[index].topics).toEqual(topics)
  })
  expect(graphNodesFor(roadmap, 'test-exam')).toEqual(nodes)
  expect(JSON.stringify(roadmap)).toBe(before)
 })

 it('keeps stage topics and groups only stage-free practice phases in a terminal step', async () => {
  const { examCatalog, graphNodesFor, planForJob, stepperFor } = await import('./data/roadmaps')
  const nodes = graphNodesFor(examCatalog[0], 'test-exam')
  const plan = planForJob(props.activeJob, props.now)
  const phases = plan.phases.map(phase => ({
   ...phase, stageNames: phase.id === 'pyq' || phase.id === 'foundation' ? [] : ['Stage'],
  }))
  const input = { ...plan, phases }
  const before = JSON.stringify({ input, nodes })
  const steps = stepperFor(input, nodes)
  expect(steps.slice(0, nodes.length)).toEqual(nodes.map(node => ({ ...node, kind: 'stage' })))
  expect(steps.at(-1)).toEqual({
   id: 'practice', name: 'Practice', kind: 'practice', phases: phases.filter(phase => phase.id === 'pyq'),
  })
  expect(stepperFor({ ...input, phases: [] }, nodes)).toEqual(steps.slice(0, nodes.length))
  expect(stepperFor(input, nodes)).toEqual(steps)
  expect(JSON.stringify({ input, nodes })).toBe(before)
 })

 it('has valid weightage and difficulty throughout the catalog', async () => {
  const { examCatalog, graphNodesFor } = await import('./data/roadmaps')
  for (const exam of examCatalog) {
   for (const node of graphNodesFor(exam, exam.name)) {
    for (const { topic } of node.topics) {
     expect(typeof topic.weightage).toBe('number')
     expect(topic.weightage).toBeGreaterThanOrEqual(1)
     expect(topic.weightage).toBeLessThanOrEqual(100)
     expect(['foundation', 'moderate', 'advanced']).toContain(topic.difficulty)
    }
   }
  }
 })

 it.each([false, true])('opens one topic and tracks checkbox readiness with reduced motion = %s', async reduced => {
  const { default: RoadmapHub } = await import('./components/RoadmapHub')
  const { window, document } = parseHTML('<html><body><main></main></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener: vi.fn() }))
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.querySelector('main')!
  const root = createRoot(container)
  const click = (element: Element) => act(async () => {
   element.dispatchEvent(new window.Event('click', { bubbles: true }))
  })

  try {
   await act(async () => root.render(createElement(RoadmapHub, props)))
   const tabs = container.querySelectorAll('[role="tab"]')
   const press = (tab: Element, key: string) => act(async () => {
    tab.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key }))
   })
   expect(tabs[0].getAttribute('tabindex')).toBe('0')
   await press(tabs[0], 'ArrowRight')
   expect(tabs[0].getAttribute('tabindex')).toBe('-1')
   expect(tabs[1].getAttribute('aria-selected')).toBe('true')
   expect(container.querySelectorAll('[role="tabpanel"]')).toHaveLength(1)
   expect(container.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe(tabs[1].id)
   await press(tabs[1], 'Home')
   const [first, second] = container.querySelectorAll('.roadmap-card__head')
   expect(first.getAttribute('aria-expanded')).toBe('true')
   await click(first)
   expect(container.querySelector('.roadmap-pill')).toBeNull()
   await click(second)
   expect(second.getAttribute('aria-expanded')).toBe('true')
   expect(container.querySelectorAll('.roadmap-card__panel')).toHaveLength(1)
   const checkbox = container.querySelector('.roadmap-pill[role="checkbox"]')!
   await click(checkbox)
   expect(checkbox.getAttribute('aria-checked')).toBe('true')
   expect(container.querySelector('.roadmap-readiness [aria-live="polite"]')?.textContent)
    .toMatch(/· 1 of \d+ items/)
   if (reduced) {
    expect(container.querySelector('.roadmap-card__panel')?.getAttribute('style')).not.toContain('opacity:0')
    expect(container.querySelector('.roadmap-panel > div')?.getAttribute('style')).not.toContain('opacity:0')
   }
  } finally {
   await act(async () => {
    root.unmount()
    // Let Motion finish its queued layout work before removing the DOM globals.
   })
   vi.unstubAllGlobals()
  }
 })
})
