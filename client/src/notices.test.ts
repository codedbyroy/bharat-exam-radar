import { noticeSummary } from './components/summary'
import { formatDate, formatDeadlineDate, formatStatus } from './components/format'
import { describe, expect, it, vi } from 'vitest'
import { api } from './api'
import { parseHTML } from 'linkedom'
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ProfileModal } from './components/ProfileModal'
import { renderToStaticMarkup } from 'react-dom/server'
import { eligibilityMatches, badgeEligibilityMatches, matchesProfile, findTrendingJob, updateJob, uniqueJobs, isExpired, showUnexpired } from './App'
import { JobCard } from './components/JobCard'
import { JobDetailModal, destinationLabel, hasDistinctOfficialLink, loadCurrentDetail } from './components/JobDetailModal'
import { SyncStatusBar } from './components/SyncStatusBar'
import { emptyProfile, type Job } from './types'

const job: Job = { id: '1', title: 'Exam notice', organization: 'Board', category: 'SSC', qualification: [], minAge: 0, maxAge: 0, state: 'All India', notificationUrl: 'https://example.org/notice', applyUrl: 'https://example.org/notice' }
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
  expect(card).toContain(' · All India')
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
 expect(card).toContain('Eligibility:')
 expect(card).toContain('Graduate')
 expect(card).not.toContain('42 vacancies')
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

it('treats timed deadlines as expired after cutoff and aligns IST dates across card and modal', () => {
  const morningCutoff = Date.parse('2026-12-08T10:00:00+05:30')
  const timedJob: Job = { ...job, lastDate: '2026-12-08T09:00:00+05:30', status: 'active' }
  expect(isExpired(timedJob, morningCutoff)).toBe(true)
  expect(showUnexpired(timedJob, { hideExpired: true, search: '', level: 'All', state: '', category: '', categories: [], includeNational: true, centers: [], qualification: '', age: '', reservation: 'General', women: '', status: '', sort: 'Latest', bookmarked: false }, morningCutoff)).toBe(false)
  const closedCard = renderToStaticMarkup(createElement(JobCard, { job: timedJob, now: morningCutoff, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
  expect(closedCard).toContain('Closed')
  expect(closedCard).not.toContain('Closes today')

  const utcLateJob: Job = { ...job, lastDate: '2026-12-08T20:00:00Z', status: 'active' }
  const beforeLate = Date.parse('2026-12-08T20:00:00+05:30')
  const card = renderToStaticMarkup(createElement(JobCard, { job: utcLateJob, now: beforeLate, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
  const modal = renderToStaticMarkup(createElement(JobDetailModal, { job: utcLateJob, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  expect(card).toContain('9 Dec 2026, 1:30 am IST')
  expect(modal).toContain('09 Dec 2026, 1:30 am IST')
  expect(modal).not.toContain('08 Dec 2026')
  expect(formatDate('2026-12-08')).toBe('08 Dec 2026')
  expect(formatDeadlineDate('2026-12-08')).toContain('time unconfirmed')
})

it('classifies homepages, IndGovtJobs links, and inline modal bookmark errors accurately', () => {
  const sampleHomepage = renderToStaticMarkup(createElement(JobDetailModal, {
    job: { ...job, applyUrl: 'https://upsc.gov.in', notificationUrl: '', sourceUrl: 'https://upsc.gov.in', isSample: true },
    close: () => {},
    bookmarked: false,
    onBookmark: () => {},
  }))
  expect(sampleHomepage).toContain('Official site on upsc.gov.in')
  expect(sampleHomepage).not.toContain('Apply on upsc.gov.in')
  expect(sampleHomepage).toContain('Official application link unavailable')

  const aggregatorLink = renderToStaticMarkup(createElement(JobDetailModal, {
    job: { ...job, applyUrl: 'https://www.indgovtjobs.in/2026/ssc-notice.html', notificationUrl: '', sourcePortal: 'IndGovtJobs', sourceUrl: 'https://www.indgovtjobs.in/2026/ssc-notice.html' },
    close: () => {},
    bookmarked: false,
    onBookmark: () => {},
    bookmarkError: 'Could not update bookmark. Please try again.',
  }))
  expect(aggregatorLink).toContain('View notice on www.indgovtjobs.in')
  expect(aggregatorLink).not.toContain('Apply on www.indgovtjobs.in')
  expect(aggregatorLink).toContain('Could not update bookmark. Please try again.')
  expect(aggregatorLink).toContain('Retry')

  const liveBareHomepage = renderToStaticMarkup(createElement(JobDetailModal, {
    job: { ...job, applyUrl: 'https://ssc.gov.in/', notificationUrl: '', sourceUrl: 'https://ssc.gov.in/' },
    close: () => {},
    bookmarked: false,
    onBookmark: () => {},
  }))
  expect(liveBareHomepage).toContain('Official site on ssc.gov.in')
  expect(liveBareHomepage).not.toContain('Apply on ssc.gov.in')
})

it('tracks timed startDate openings transitions on job cards', () => {
  const timedStart: Job = { ...job, status: 'upcoming', startDate: '2026-12-08T10:00:00+05:30', lastDate: '2026-12-12T18:00:00+05:30' }
  const beforeOpen = Date.parse('2026-12-08T09:30:00+05:30')
  const afterOpen = Date.parse('2026-12-08T10:05:00+05:30')
  expect(renderToStaticMarkup(createElement(JobCard, { job: timedStart, now: beforeOpen, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))).toContain('Application opens')
  expect(renderToStaticMarkup(createElement(JobCard, { job: timedStart, now: afterOpen, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))).toContain('Closes in 4 days')
})
