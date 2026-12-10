import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { fuzzySearchMatch, jobMatchesCategory, istToday, deadline, applicationDeadlineCutoff, isExpired, hasConfiguredPreferences, matchesCenter, readFilters, matchesProfile, evaluateProfileMatch, rankForYou, badgeEligibilityMatches, eligibilityMatches, explicitEligibilityMatches, statusMatches, activeJobCount, showUnexpired, uniqueJobs, isCurrentLoad, mergeSyncJobs, jobsForView, selectRoadmapNoticeFilters, roadmapCategoryFallback, applyRoadmapCategoryFallback } from './App'
import { JobCard } from './components/JobCard'
import { FilterSidebar } from './components/FilterSidebar'
import { rankCommandNotices } from './components/CommandPalette'
import { defaultFilters, emptyProfile, type Job } from './types'

it('matches typos and prefixes across searchable job fields', () => {
 const job: Job = { id: '1', title: 'SSC Recruitment 2026', organization: 'Staff Selection Commission', category: 'Government', state: 'Bihar' }
 expect(fuzzySearchMatch(job, 'recrutment')).toBe(true)
 expect(fuzzySearchMatch(job, 'recrut')).toBe(true)
 expect(fuzzySearchMatch(job, 'commision')).toBe(true)
 expect(fuzzySearchMatch(job, 'goverment')).toBe(true)
 expect(fuzzySearchMatch(job, 'bihar')).toBe(true)
 expect(fuzzySearchMatch(job, 'railway')).toBe(false)
 expect(fuzzySearchMatch(job, 'SSC Recruitment')).toBe(true)
})

describe('centre and deadline filters', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('restores centre and deadline URL parameters', () => {
    vi.stubGlobal('window', { location: { search: '?center=Patna&center=Delhi+NCR&sort=Closing+Soonest&status=Closing+Soon&search=teacher' } })
    expect(readFilters()).toMatchObject({ centers: ['Patna', 'Delhi NCR'], sort: 'Closing Soonest', status: 'Closing Soon', search: 'teacher' })
  })

  it('enables controls when data is available', () => {
    const html = renderToStaticMarkup(createElement(FilterSidebar, { filters: defaultFilters, setFilters: () => {}, clear: () => {}, hasCenters: true, hasDeadlines: true }))
    expect(html).toContain('EXAM CENTRE PREFERENCE')
    expect(html).toMatch(/<button aria-pressed="false" class="">Patna<\/button>/)
    expect(html).toContain('<option value="Closing Soonest">Closing Soonest</option>')
    expect(html).toContain('<option value="closing_soon">Closing Soon</option>')
  })

  it('matches Delhi NCR to both centre spellings', () => {
    expect(matchesCenter('Delhi NCR', 'Delhi')).toBe(true)
    expect(matchesCenter('Delhi NCR', 'Delhi NCR')).toBe(true)
    expect(matchesCenter('Delhi NCR', 'Patna')).toBe(false)
  })

  it('disables controls without data and sorts invalid deadlines last', () => {
    const html = renderToStaticMarkup(createElement(FilterSidebar, { filters: defaultFilters, setFilters: () => {}, clear: () => {}, hasCenters: false, hasDeadlines: false }))
    expect(html).toMatch(/<button disabled="" aria-pressed="false" class="">Patna<\/button>/)
    expect(html).toContain('<option value="closing_soon">Closing Soon</option>')
    expect(deadline('invalid')).toBe(Infinity)
    expect(deadline('2026-12-31')).toBeLessThan(deadline(undefined))
  })
})

it('keeps unknown requirements while excluding known conflicts', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC' }
 const profile = { ...emptyProfile, age: 25, qualification: 'Graduate' }
 expect(matchesProfile(job, profile)).toBe(true)
 expect(matchesProfile({ ...job, minAge: 18, maxAge: 30, qualification: ['Graduate'] }, profile)).toBe(true)
 expect(matchesProfile({ ...job, minAge: 26 }, profile)).toBe(false)
 expect(matchesProfile({ ...job, qualification: ['Diploma'] }, profile)).toBe(false)
 const renderCard = (notice: Job) => renderToStaticMarkup(createElement(JobCard, { job: notice, eligibilityMatch: badgeEligibilityMatches(notice, profile.qualification, profile.age), bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
 expect(renderCard(job)).not.toContain('Eligibility unknown')
 expect(renderCard({ ...job, minAge: 18, maxAge: 30, qualification: ['Graduate'] })).toContain('Eligibility: Matches your preferences')
})

it('ranks profile matches without requiring a preferred centre and falls back when strict matches are empty', () => {
 const profile = { ...emptyProfile, homeState: 'Bihar', preferredCenters: ['Patna'], targetExams: ['SSC'], age: 25 }
 const national: Job = { id: '1', title: 'National', organization: 'Board', category: 'SSC', state: 'All India', level: 'National', examCenters: [] }
 const local: Job = { ...national, id: '2', state: 'Bihar', level: 'State', examCenters: ['Patna'], minAge: 18, maxAge: 30 }
 const other: Job = { ...national, id: '3', state: 'Delhi', level: 'State', category: 'Police' }
 expect(rankForYou([national, other, local], profile).map(job => job.id)).toEqual(['2', '1'])
 expect(rankForYou([other, local], { ...profile, targetExams: ['Teaching'] }).map(job => job.id)).toEqual(['2', '3'])
})


it('matches explicit eligibility only when requirements are known', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC' }
 expect(explicitEligibilityMatches(job, 'Graduate', '')).toBe(false)
 expect(explicitEligibilityMatches(job, '', 25)).toBe(false)
 expect(explicitEligibilityMatches({ ...job, qualification: ['Graduate'], minAge: 18, maxAge: 30 }, 'Graduate', 25)).toBe(true)
 expect(explicitEligibilityMatches({ ...job, qualification: ['Diploma'], minAge: 18, maxAge: 30 }, 'Graduate', 25)).toBe(false)
})

it('requires every stated criterion for the eligibility badge', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC', qualification: ['Graduate'], minAge: 18, maxAge: 30 }
 expect(badgeEligibilityMatches(job, 'Graduate', '')).toBe(false)
 expect(badgeEligibilityMatches(job, '', 25)).toBe(false)
 expect(badgeEligibilityMatches(job, 'Graduate', 25)).toBe(true)
 expect(badgeEligibilityMatches({ ...job, qualification: [] }, 'Graduate', 18)).toBe(false)
 expect(badgeEligibilityMatches({ ...job, minAge: 0, maxAge: 0 }, 'Graduate', 25)).toBe(false)
 expect(badgeEligibilityMatches({ ...job, minAge: 0 }, 'Graduate', 25)).toBe(false)
 expect(badgeEligibilityMatches({ ...job, maxAge: 0 }, 'Graduate', 25)).toBe(false)
 expect(badgeEligibilityMatches(job, 'Diploma', 25)).toBe(false)
 expect(badgeEligibilityMatches(job, 'Graduate', 18)).toBe(true)
 expect(badgeEligibilityMatches(job, 'Graduate', 30)).toBe(true)
 expect(badgeEligibilityMatches({ ...job, minAge: 18, maxAge: 0 }, 'Graduate', 17)).toBe(false)
 expect(badgeEligibilityMatches({ ...job, minAge: 0 }, 'Graduate', 31)).toBe(false)
 expect(badgeEligibilityMatches({ ...job, qualification: [], minAge: 0, maxAge: 0 }, 'Graduate', 25)).toBe(false)
})

it('matches status labels and API values', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC', status: 'admit_card' }
 expect(statusMatches(job, 'Admit Card')).toBe(true)
 expect(statusMatches({ ...job, status: 'result' }, 'result')).toBe(true)
 expect(statusMatches({ ...job, status: 'active' }, 'Active')).toBe(true)
 expect(statusMatches({ ...job, status: 'active', lastDate: '2026-12-10' }, 'closing_soon', Date.parse('2026-12-06'))).toBe(true)
 expect(statusMatches(job, 'Result')).toBe(false)
 expect(statusMatches({ ...job, status: 'unverified', lastDate: '2026-12-06' }, 'closing_soon', Date.parse('2026-12-06T18:30:00Z'))).toBe(false)
 expect(statusMatches({ ...job, status: 'closing_soon', lastDate: '2026-12-01' }, 'closing_soon', Date.parse('2026-12-06'))).toBe(false)
 expect(statusMatches({ ...job, status: 'closing_soon', lastDate: undefined }, 'closing_soon', Date.parse('2026-12-06'))).toBe(true)
})

it('keeps status filters distinct', () => {
 const job: Job = { id: '1', title: 'Online Form', organization: 'Board', category: 'SSC' }
 const statuses = ['active', 'open', 'unverified', 'closing_soon', 'admit_card', 'result']
 for (const status of statuses) {
  const notice = { ...job, status, lastDate: '2026-12-10' }
  expect(statusMatches(notice, 'Closing Soon', Date.parse('2026-12-06T12:00:00Z'))).toBe(['active', 'open', 'unverified', 'closing_soon'].includes(status))
  expect(statusMatches(notice, 'Admit Card')).toBe(status === 'admit_card')
  expect(statusMatches(notice, 'Result')).toBe(status === 'result')
  expect(statusMatches(notice, 'Active')).toBe(status === 'active' || status === 'open')
 }
})

it('matches all opening statuses for New Jobs', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC' }
 for (const status of ['active', 'closing_soon', 'upcoming']) expect(statusMatches({ ...job, status }, 'openings')).toBe(true)
 expect(statusMatches({ ...job, status: 'unverified', lastDate: undefined }, 'openings')).toBe(true)
 for (const status of ['result', 'admit_card', 'answer_key', 'syllabus', 'closed', 'expired']) expect(statusMatches({ ...job, status }, 'openings')).toBe(false)
})

it('counts active notices and applies the expired toggle', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC', status: 'active' }
 const now = new Date(2026, 11, 6, 12).getTime()
 const expired = { ...job, lastDate: '2026-12-05' }
 expect(activeJobCount([job, { ...job, status: 'active', lastDate: '2026-12-06' }, expired, ...['result', 'admit_card', ' ANSWER_KEY ', ' SYLLABUS ', 'expired', 'closed'].map(status => ({ ...job, status }))], now)).toBe(2)
 expect(showUnexpired({ ...job, status: ' CLOSED ' }, defaultFilters, now)).toBe(false)
 expect(showUnexpired({ ...job, status: 'expired' }, defaultFilters, now)).toBe(false)
 expect(showUnexpired({ ...job, status: 'closed' }, { ...defaultFilters, hideExpired: false }, now)).toBe(true)
 expect(showUnexpired(expired, defaultFilters, now)).toBe(false)
 expect(showUnexpired(expired, { ...defaultFilters, hideExpired: false }, now)).toBe(true)
 expect(showUnexpired({ ...expired, status: 'result' }, defaultFilters, now)).toBe(true)
 expect(showUnexpired({ ...expired, status: 'admit_card' }, defaultFilters, now)).toBe(true)
 expect(showUnexpired({ ...expired, status: 'answer_key' }, defaultFilters, now)).toBe(true)
expect(showUnexpired({ ...expired, status: 'syllabus' }, { ...defaultFilters, hideExpired: true }, now)).toBe(true)
 const html = renderToStaticMarkup(createElement(FilterSidebar, { filters: defaultFilters, setFilters: () => {}, clear: () => {}, hasCenters: false, hasDeadlines: false }))
 expect(html).toMatch(/Hide expired openings<\/span><input type="checkbox" checked=""/)
})

it('uses IST dates across browser timezones and at midnight', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC', lastDate: '2026-12-06' }
 const before = Date.parse('2026-12-06T18:29:59Z')
 const after = Date.parse('2026-12-06T18:30:00Z')
 expect(istToday(before)).toBe('2026-12-06')
 expect(istToday(after)).toBe('2026-12-07')
 expect(showUnexpired(job, defaultFilters, before)).toBe(true)
 expect(showUnexpired(job, defaultFilters, after)).toBe(false)
 const original = Intl.DateTimeFormat
 vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: function () { throw new RangeError('unsupported timezone') } })
 expect(istToday(after)).toBe('2026-12-07')
 vi.unstubAllGlobals()
 expect(Intl.DateTimeFormat).toBe(original)
})

it('excludes closed, expired, result, admit card and answer key notices from closing soon', () => {
 const now = Date.parse('2026-12-06T12:00:00Z')
 for (const status of [' CLOSED ', 'expired', 'result', 'admit_card', 'answer_key']) {
  expect(statusMatches({ status, lastDate: '2026-12-10' } as any, 'closing_soon', now)).toBe(false)
 }
})

 it('guards filtered job lists against string-equivalent duplicate keys', () => {
  const jobs = [{ id: 1, title: 'First' }, { id: '1', title: 'Duplicate' }, { id: '2', title: 'Second' }] as Job[]
  expect(uniqueJobs(jobs).filter(job => job.title !== 'Second').map(job => job.title)).toEqual(['First'])
 })

it('rejects initial load results after a newer sync', () => {
 const committed = { current: 0 }
 const initial = committed.current
 const generation = { current: 0 }
 generation.current++ // A failed sync starts but does not commit.
 expect(isCurrentLoad(initial, committed.current)).toBe(true)
 committed.current++ // A successful sync commits fresh jobs.
 expect(isCurrentLoad(initial, committed.current)).toBe(false)
})

it('preserves matching enriched jobs when merging a sync snapshot', () => {
 const incoming: Job = { id: 1, title: 'Notice', organization: 'Board', category: 'SSC', dateModified: '2026-12-06' }
 const enriched: Job = { ...incoming, id: '1', enrichedAt: '2026-12-07', description: 'Details' }
 const started = Date.parse('2026-12-06T12:00:00Z')
 expect(mergeSyncJobs([{ ...incoming, dateModified: undefined }], [{ ...enriched, dateModified: undefined, enrichedAt: '2026-12-06' }], started)).toEqual([{ ...incoming, dateModified: undefined }])
 expect(mergeSyncJobs([{ ...incoming, stageOneHash: 'new' }], [{ ...enriched, stageOneHash: 'old' }], started)).toEqual([{ ...incoming, stageOneHash: 'new' }])
 expect(mergeSyncJobs([incoming], [enriched], started)).toEqual([enriched])
 expect(mergeSyncJobs([{ ...incoming, dateModified: '2026-12-08' }], [enriched], started)).toEqual([{ ...incoming, dateModified: '2026-12-08' }])
 expect(mergeSyncJobs([{ ...incoming, enrichedAt: '2026-12-09' }], [enriched], started)).toEqual([{ ...incoming, enrichedAt: '2026-12-09' }])
 expect(mergeSyncJobs([{ ...incoming, id: 2 }], [enriched], started)).toEqual([{ ...incoming, id: 2 }])
 expect(mergeSyncJobs([], [enriched], started)).toEqual([])
})

it('includes pruned snapshots only for saved or bookmarked views', () => {
 const live: Job = { id: '1', title: 'Live', organization: 'Board', category: 'SSC' }
 const pruned: Job = { ...live, id: '2', title: 'Pruned' }
 for (const view of ['all', 'state', 'forYou', 'saved']) {
  expect(jobsForView([live], [{ ...live, title: 'Old' }, pruned], view === 'saved').map(job => job.title)).toEqual(view === 'saved' ? ['Live', 'Pruned'] : ['Live'])
 }
 expect(jobsForView([live], [pruned], true).map(job => job.id)).toEqual(['1', '2'])
})

it('prefers matching enriched snapshots in saved and bookmarked views', () => {
 const live: Job = { id: 1, title: 'Live', organization: 'Board', category: 'SSC', dateModified: '2026-12-06', stageOneHash: 'same' }
 const saved: Job = { ...live, id: '1', enrichedAt: '2026-12-07', description: 'Details' }
 expect(jobsForView([live], [saved], true)).toEqual([saved])
 expect(jobsForView([live], [saved], false)).toEqual([live])
 expect(jobsForView([{ ...live, stageOneHash: 'new' }], [saved], true)).toEqual([{ ...live, stageOneHash: 'new' }])
 expect(jobsForView([{ ...live, enrichedAt: '2026-12-08' }], [saved], true)).toEqual([{ ...live, enrichedAt: '2026-12-08' }])
})

it('matches active notices entering the seven-day IST window', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC', status: 'active', lastDate: '2026-12-14' }
 expect(statusMatches(job, 'closing_soon', Date.parse('2026-12-06T18:29:59Z'))).toBe(false)
 expect(statusMatches(job, 'closing_soon', Date.parse('2026-12-06T18:30:00Z'))).toBe(true)
})

it('excludes upcoming notices until their application window opens', () => {
 const job: Job = { id: '1', title: 'Notice', organization: 'Board', category: 'SSC', status: 'upcoming', startDate: '2026-12-07', lastDate: '2026-12-10' }
 expect(statusMatches(job, 'closing_soon', Date.parse('2026-12-06T12:00:00Z'))).toBe(false)
 expect(statusMatches(job, 'closing_soon', Date.parse('2026-12-07T12:00:00Z'))).toBe(true)
 expect(statusMatches({ ...job, startDate: undefined }, 'closing_soon', Date.parse('2026-12-07T12:00:00Z'))).toBe(false)
})

it('treats same-day timed IST deadlines as expired once the cutoff passes and detects configured preferences', () => {
 const timed: Job = { id: '1', title: 'Timed Notice', organization: 'UPSC', category: 'UPSC', status: 'closing_soon', lastDate: '2026-12-06T09:00:00+05:30' }
 const beforeCutoff = Date.parse('2026-12-06T08:30:00+05:30')
 const afterCutoff = Date.parse('2026-12-06T10:00:00+05:30')
 expect(isExpired(timed, beforeCutoff)).toBe(false)
 expect(showUnexpired(timed, defaultFilters, beforeCutoff)).toBe(true)
 expect(statusMatches(timed, 'closing_soon', beforeCutoff)).toBe(true)
 expect(applicationDeadlineCutoff(timed, beforeCutoff)).toBe(Date.parse('2026-12-06T09:00:00+05:30'))

 expect(isExpired(timed, afterCutoff)).toBe(true)
 expect(showUnexpired(timed, defaultFilters, afterCutoff)).toBe(false)
 expect(statusMatches(timed, 'closing_soon', afterCutoff)).toBe(false)
 expect(applicationDeadlineCutoff(timed, afterCutoff)).toBe(Infinity)

 expect(hasConfiguredPreferences(null)).toBe(false)
 expect(hasConfiguredPreferences(emptyProfile)).toBe(false)
 expect(hasConfiguredPreferences({ ...emptyProfile, age: 90 })).toBe(true)
})

it('prevents fuzzy edit matches on short tokens, matches multi-category notices, and ranks exact command matches first', () => {
 const nda: Job = { id: 'nda', title: 'UPSC NDA Examination', organization: 'UPSC', category: 'Defence', categories: ['Defence', 'UPSC'] }
 const cgl: Job = { id: 'cgl', title: 'SSC CGL Notification', organization: 'SSC', category: 'SSC' }
 const rrb: Job = { id: 'rrb', title: 'RRB NTPC Recruitment', organization: 'RRB', category: 'Railways' }
  expect(fuzzySearchMatch(cgl, 'cds')).toBe(false)
  expect(fuzzySearchMatch(cgl, 'xyz')).toBe(false)
  expect(fuzzySearchMatch(cgl, 'ssc')).toBe(true)
  // Short acronyms get a bounded single-character typo allowance.
  expect(fuzzySearchMatch(cgl, 'cgg')).toBe(true)
  expect(fuzzySearchMatch(cgl, 'xxl')).toBe(false)

  // The typo distance compares full words, not prefixes: "IAS" must not match
  // Associate/Assam/Inspector/Assistant, but a real IAS notice still matches.
  const mixed: Job = { id: 'mixed', title: 'SBI Junior Associate Recruitment', organization: 'SBI', category: 'Banking', state: 'Assam' }
  expect(fuzzySearchMatch(mixed, 'ias')).toBe(false)
  expect(fuzzySearchMatch(mixed, 'zzqq')).toBe(false)
  expect(fuzzySearchMatch(mixed, 'assam')).toBe(true)
  const upsc: Job = { id: 'upsc', title: 'UPSC IAS Examination', organization: 'UPSC', category: 'UPSC' }
  expect(fuzzySearchMatch(upsc, 'ias')).toBe(true)
  // Distance-based matches must share the first character: "IAS" must not
  // surface "RAS Examination" (edit distance 1, first letter differs).
  const ras: Job = { id: 'ras', title: 'RAS Examination', organization: 'RPSC', category: 'State PSC' }
  expect(fuzzySearchMatch(ras, 'ias')).toBe(false)
  expect(fuzzySearchMatch(ras, 'ras')).toBe(true)
 expect(jobMatchesCategory(nda, 'UPSC')).toBe(true)
 expect(jobMatchesCategory(nda, 'Defence')).toBe(true)
 expect(jobMatchesCategory(nda, 'SSC')).toBe(false)
 expect(rankCommandNotices([rrb, cgl, nda], 'ssc').map(j => j.id)).toEqual(['cgl'])
  expect(rankCommandNotices([rrb, { ...cgl, id: 'cgl-2', title: 'Combined Graduate Exam', organization: 'SSC' }, cgl], 'ssc')[0].id).toBe('cgl')
})

it('matches equivalent qualifications through the hierarchy', () => {
  const get: Job = { id: 'get', title: 'Graduate Engineer Trainee through GATE', organization: 'NTPC', category: 'PSU', qualification: ['B.Tech'], minAge: 18, maxAge: 27 }
  // B.Tech satisfies the Graduate pill / filter.
  expect(explicitEligibilityMatches(get, 'Graduate', '')).toBe(true)
  expect(eligibilityMatches(get, 'Graduate', '')).toBe(true)
  expect(explicitEligibilityMatches(get, '12th', '')).toBe(false)
  expect(explicitEligibilityMatches(get, '10th', '')).toBe(false)
  // Diploma stays its own group.
  const junior = { ...get, id: 'junior', qualification: ['Diploma'] }
  expect(explicitEligibilityMatches(junior, 'Diploma', '')).toBe(true)
  expect(explicitEligibilityMatches(junior, 'Graduate', '')).toBe(false)
  // Post-Graduate is a separate group from Graduate.
  const research = { ...get, id: 'research', qualification: ['M.Tech'] }
  expect(explicitEligibilityMatches(research, 'Post-Graduate', '')).toBe(true)
  expect(explicitEligibilityMatches(research, 'Graduate', '')).toBe(false)
  // The reverse direction: a B.Tech profile matches a generic Graduate notice.
  expect(eligibilityMatches({ ...get, qualification: ['Graduate'] }, 'B.Tech', '')).toBe(true)
  // Profile match evaluation uses the same hierarchy.
  const profile = { ...emptyProfile, qualification: 'Graduate' }
  expect(evaluateProfileMatch(get, profile).matchedWeight).toBe(10)
})

it('tokenizes hyphenated and underscored queries like whitespace ones', () => {
  const rrbGroupD: Job = { id: 'rrb-group-d', title: 'RRB Group D Recruitment', organization: 'Railway Recruitment Boards', category: 'Railways' }
  expect(fuzzySearchMatch(rrbGroupD, 'rrb group d')).toBe(true)
  expect(fuzzySearchMatch(rrbGroupD, 'rrb-group-d')).toBe(true)
  expect(fuzzySearchMatch(rrbGroupD, 'rrb_group_d')).toBe(true)
  expect(fuzzySearchMatch(rrbGroupD, 'rrb-ntpc')).toBe(false)
})

it('keeps the Post-Graduate pill populated with PG-level notices', () => {
  const pg: Job = { id: 'pg', title: 'UGC NET Examination', organization: 'NTA', category: 'Teaching', qualification: ['Post-Graduate'], minAge: 21, maxAge: 35 }
  expect(explicitEligibilityMatches(pg, 'Post-Graduate', '')).toBe(true)
  expect(explicitEligibilityMatches(pg, 'Graduate', '')).toBe(false)
})

it('distinguishes confirmed_open from openings and prevents cross-commission roadmap homonym mismatches', () => {
 const openJob: Job = { id: '1', title: 'UPSC Civil Services', organization: 'UPSC', category: 'UPSC', status: 'active' }
 const upcomingJob: Job = { id: '2', title: 'Future Form', organization: 'SSC', category: 'SSC', status: 'upcoming' }
 const unverifiedJob: Job = { id: '3', title: 'Unverified Notice', organization: 'SSC', category: 'SSC', status: 'unverified' }
 expect(statusMatches(openJob, 'confirmed_open')).toBe(true)
 expect(statusMatches(upcomingJob, 'confirmed_open')).toBe(false)
 expect(statusMatches(unverifiedJob, 'confirmed_open')).toBe(false)

  const bpsc: Job = { id: 'bpsc', title: 'BPSC Civil Services Examination', organization: 'BPSC', category: 'State PSC' }
  expect(selectRoadmapNoticeFilters([bpsc], 'UPSC Civil Services', { id: 'upsc-cse', name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', noticeAliases: ['UPSC Civil Services', 'UPSC CSE'], category: 'UPSC' })).toEqual({ search: 'UPSC Civil Services' })
  const nda: Job = { id: 'nda', title: 'NDA Examination', organization: 'UPSC', category: 'Defence', categories: ['Defence', 'UPSC'] }
  expect(selectRoadmapNoticeFilters([nda], 'UPSC Civil Services', { id: 'upsc-cse', name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', noticeAliases: ['UPSC Civil Services', 'UPSC CSE'], category: 'UPSC' })).toEqual({ search: 'UPSC Civil Services' })
  // The broader category fallback is offered explicitly, never applied silently.
  expect(roadmapCategoryFallback([bpsc], 'UPSC Civil Services', { id: 'upsc-cse', name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', noticeAliases: ['UPSC Civil Services', 'UPSC CSE'], category: 'UPSC' })).toBeNull()
  expect(roadmapCategoryFallback([nda], 'UPSC Civil Services', { id: 'upsc-cse', name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', noticeAliases: ['UPSC Civil Services', 'UPSC CSE'], category: 'UPSC' })).toEqual({ category: 'UPSC', label: 'UPSC CSE' })
})

it('clears the retained exam search when opting into the broader roadmap category', () => {
  const withExamSearch = { ...defaultFilters, search: 'UPSC Civil Services' }
  const applied = applyRoadmapCategoryFallback(withExamSearch, { category: 'UPSC' })
  expect(applied.search).toBe('')
  expect(applied.category).toBe('UPSC')
  expect(applied.categories).toEqual(['UPSC'])
  // The retained search would otherwise exclude the wider category's notices.
  expect(applied).not.toHaveProperty('search', 'UPSC Civil Services')
})

it('excludes a timed notice from the upcoming filter once its opening time passes', () => {
  const now = Date.parse('2026-12-07T09:30:00+05:30')
  const opening: Job = { id: '1', title: 'SSC CGL', organization: 'SSC', category: 'SSC', status: 'upcoming', startDate: '2026-12-07T09:00:00+05:30' }
  const stillUpcoming: Job = { id: '2', title: 'SSC CHSL', organization: 'SSC', category: 'SSC', status: 'upcoming', startDate: '2026-12-07T18:00:00+05:30' }
  expect(statusMatches(opening, 'upcoming', now)).toBe(false)
  expect(statusMatches(stillUpcoming, 'upcoming', now)).toBe(true)
  expect(statusMatches(opening, 'confirmed_open', now)).toBe(true)
})

it('normalizes comparable profile match percentages and flags insufficient data honestly', () => {
 const notice: Job = { id: '1', title: 'SSC CGL', organization: 'SSC', category: 'SSC', state: 'All India', level: 'National' }
 const evalWithMissing = evaluateProfileMatch(notice, { ...emptyProfile, targetExams: ['SSC'], age: 24 })
 expect(evalWithMissing.score).toBe(100)
 expect(evalWithMissing.insufficient).toBe(false)
 expect(evalWithMissing.note).toContain('omits age')

  const centersOnlyEval = evaluateProfileMatch(notice, { ...emptyProfile, preferredCenters: ['Patna'] })
  expect(centersOnlyEval.score).toBeNull()
  expect(centersOnlyEval.insufficient).toBe(true)
  expect(centersOnlyEval.note).toContain('centres')
})

it('states how many criteria an age-only profile match actually checked', () => {
  const ageNotice: Job = { id: '1', title: 'SSC CGL', organization: 'SSC', category: 'SSC', state: 'All India', level: 'National', minAge: 18, maxAge: 30 }
  const ageOnly = evaluateProfileMatch(ageNotice, { ...emptyProfile, age: 24 })
  expect(ageOnly.score).toBe(100)
  expect(ageOnly.insufficient).toBe(false)
  expect(ageOnly.note).toBe('1/1 checked')
})

it('keeps invalid age drafts out of committed filter state and signals drawer validation', async () => {
 const { window, document } = parseHTML('<html><body><main></main></body></html>')
 Object.defineProperty(document, 'oninput', { value: null, configurable: true })
 vi.stubGlobal('window', window)
 vi.stubGlobal('document', document)
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
 vi.resetModules()
 const { createElement: h, act: domAct } = await import('react')
 const { createRoot: createDomRoot } = await import('react-dom/client')
 const { FilterSidebar: Sidebar } = await import('./components/FilterSidebar')
 const container = document.querySelector('main')!
 const root = createDomRoot(container)
 const setFilters = vi.fn()
 const onAgeInvalidChange = vi.fn()
 try {
  domAct(() => root.render(h(Sidebar, { filters: defaultFilters, setFilters, clear: () => {}, hasCenters: false, hasDeadlines: false, onAgeInvalidChange })))
  const ageInput = container.querySelector('input[type="number"]') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
  domAct(() => {
   setter.call(ageInput, '12')
   ageInput.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  expect(setFilters).not.toHaveBeenCalled()
  expect(ageInput.getAttribute('aria-invalid')).toBe('true')
  expect(container.textContent).toContain('Enter a whole age between 16 and 100.')
  expect(onAgeInvalidChange).toHaveBeenLastCalledWith(true)
 } finally {
  domAct(() => root.unmount())
  vi.unstubAllGlobals()
 }
})

describe('reservation-aware age matching', () => {
 const relaxJob: Job = { id: 'relax', title: 'Police Constable', organization: 'Bihar Police', category: 'Police', state: 'Bihar', qualification: ['12th'], minAge: 18, maxAge: 30, ageRelaxation: { scSt: 5, obc: 3, exServicemen: 3 } };
 it('uses effective max age per reservation in eligibilityMatches', () => {
  expect(eligibilityMatches(relaxJob, '', 32, 'General')).toBe(false);
  expect(eligibilityMatches(relaxJob, '', 32, 'SC')).toBe(true);
  expect(eligibilityMatches(relaxJob, '', 32, 'ST')).toBe(true);
  expect(eligibilityMatches(relaxJob, '', 32, 'OBC')).toBe(true);
  expect(eligibilityMatches(relaxJob, '', 33, 'OBC')).toBe(true);
  expect(eligibilityMatches(relaxJob, '', 34, 'OBC')).toBe(false);
  expect(eligibilityMatches(relaxJob, '', 33, 'Ex-Servicemen')).toBe(true);
  expect(eligibilityMatches(relaxJob, '', 34, 'Ex-Servicemen')).toBe(false);
  expect(eligibilityMatches(relaxJob, '', 31, 'General')).toBe(false);
 });
 it('uses effective max age in explicitEligibilityMatches', () => {
  expect(explicitEligibilityMatches(relaxJob, '', 32, 'General')).toBe(false);
  expect(explicitEligibilityMatches(relaxJob, '', 32, 'SC')).toBe(true);
  expect(explicitEligibilityMatches(relaxJob, '', 33, 'OBC')).toBe(true);
  expect(explicitEligibilityMatches(relaxJob, '', 34, 'OBC')).toBe(false);
 });
 it('uses effective max age in badgeEligibilityMatches', () => {
  expect(badgeEligibilityMatches(relaxJob, '12th', 32, 'General')).toBe(false);
  expect(badgeEligibilityMatches(relaxJob, '12th', 32, 'SC')).toBe(true);
 });
});
