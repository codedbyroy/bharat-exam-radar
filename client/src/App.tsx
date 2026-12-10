import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronDown, ChevronRight, Compass, Map as MapIcon, Menu, Newspaper, Radar, Search, SlidersHorizontal, UserRound, X } from 'lucide-react'
import { api, pickFresherJob } from './api'
import { categories, defaultFilters, emptyProfile, states, type Filters, type Job, type Meta, type Profile, type TrendingItem } from './types'
import { CountUp } from './components/reactbits/CountUp'
import type { ExamRoadmap } from './data/roadmaps'
import { FilterSidebar, getActiveFilters, type NoticeFilters } from './components/FilterSidebar'
import { JobCard } from './components/JobCard'
import { SyncStatusBar, type SyncAnnouncement } from './components/SyncStatusBar'
import { TrendingTicker } from './components/TrendingTicker'
import { GridBackground } from './components/reactbits/GridBackground'
import { LazyErrorBoundary } from './components/LazyErrorBoundary'
import { isDeadlinePast, istToday as formatIstToday, parseNoticeDate } from './components/format'
import { fuzzySearchMatch, jobMatchesCategory } from './utils/search'
import { qualificationMatches } from './utils/qualification'
import { effectiveMaxAge, ageRelaxationYears } from './utils/relaxation'
import { I18nContext, t as translate, useI18n, type Lang, type I18nValue } from './i18n'

export { fuzzySearchMatch, jobMatchesCategory }

const primaryCategories = ['UPSC', 'SSC', 'Banking', 'Railways', 'Defence', 'State PSC', 'Police', 'Teaching'] as const
const secondaryCategories = categories.filter(c => !(primaryCategories as readonly string[]).includes(c))
const quickQualifications = ['10th', '12th', 'Diploma', 'Graduate', 'Post-Graduate'] as const

function selectedCategory(filters: Filters): string {
 return filters.categories[0] || filters.category || ''
}

export function normalizeAgeParam(raw: string | null | undefined): string {
 if (!raw) return ''
 const trimmed = raw.trim()
 if (!/^\d+$/.test(trimmed)) return ''
 const num = Number(trimmed)
 return Number.isInteger(num) && num >= 16 && num <= 100 ? String(num) : ''
}

function statusChipLabel(normStatus: string, rawStatus: string): string {
 switch (normStatus) {
  case 'confirmed_open': return 'Open Now (Active & Closing Soon)'
  case 'openings': return 'All Recruitment Notices (incl. Upcoming & Unverified)'
  case 'active': return 'Active (excl. Closing Soon)'
  case 'closing_soon': return 'Closing Soon'
  case 'upcoming': return 'Upcoming'
  case 'unverified': return 'Unverified'
  case 'answer_key': return 'Answer Key'
  case 'syllabus': return 'Syllabus'
  default: return rawStatus.trim() || normStatus
 }
}

export function readFilters(): NoticeFilters {
 const q = new URLSearchParams(window.location.search)
 const level = q.get('level')
 const urgencyParam = q.get('urgency')
 const urgency = urgencyParam === 'today' || urgencyParam === 'week' ? urgencyParam : undefined
 const cat = q.getAll('category').map(c => c.trim()).filter(Boolean)[0] || ''
 return {
  ...defaultFilters,
  ...(urgency ? { urgency } : {}),
  search: q.get('search') || '',
  level: level === 'National' || level === 'State' ? level : 'All',
  state: q.get('state') || '',
  category: cat,
  categories: cat ? [cat] : [],
  includeNational: q.get('includeNational') !== 'false',
  reservation: q.get('reservation') || 'General',
  women: q.get('women') === 'friendly' ? 'friendly' : q.get('women') === 'only' ? 'only' : '',
  centers: q.getAll('center'),
  qualification: q.get('qualification') || '',
  age: normalizeAgeParam(q.get('age')),
  status: urgency ? '' : (q.get('status') || ''),
  sort: ['Most Vacancies', 'Closing Soonest'].includes(q.get('sort') || '') ? q.get('sort')! : 'Latest',
  bookmarked: q.get('bookmarked') === 'true',
  hideExpired: q.get('hideExpired') !== 'false',
 }
}

export function matchesCenter(center: string, value: string): boolean {
 const normalized = value.trim().toLowerCase()
 return center.toLowerCase() === 'delhi ncr' ? ['delhi', 'delhi ncr'].includes(normalized) : normalized === center.toLowerCase()
}

export function validCalendarDay(value?: string): number {
 return parseNoticeDate(value)?.dayMs ?? NaN
}

export function deadline(value?: string): number {
 const parsed = validCalendarDay(value)
 return Number.isFinite(parsed) ? parsed : Infinity
}

export function eligibilityMatches(job: Job, qualification: string, age: number | '', reservation = 'General'): boolean {
  return (!qualification || qualificationMatches(job.qualification, qualification)) &&
   (age === '' || ((!job.minAge || age >= job.minAge) && (!job.maxAge || age <= effectiveMaxAge(job, reservation))))
}

export function explicitEligibilityMatches(job: Job, qualification: string, age: number | '', reservation = 'General'): boolean {
  return (!qualification || (!!job.qualification?.length && qualificationMatches(job.qualification, qualification))) &&
   (age === '' || (!!job.minAge && !!job.maxAge && age >= job.minAge && age <= effectiveMaxAge(job, reservation)))
}

export function badgeEligibilityMatches(job: Job, qualification: string, age: number | '', reservation = 'General'): boolean {
 const qual = typeof qualification === 'string' ? qualification : ''
 const numAge = typeof age === 'number' && Number.isFinite(age) ? age : ''
 return !!job.qualification?.length && !!qual && qualificationMatches(job.qualification, qual) &&
  !!job.minAge && !!job.maxAge && numAge !== '' && numAge >= job.minAge && numAge <= effectiveMaxAge(job, reservation)
}

export function normalizeStatus(status: string): string { return status.trim().toLowerCase().replace(/[\s-]+/g, '_') }

export function istToday(now = Date.now()): string {
 return formatIstToday(now)
}

export function istWeekRange(now = Date.now()) {
 const today = Date.parse(istToday(now) + 'T00:00:00Z')
 const dow = new Date(today).getUTCDay()
 const mondayOffset = (dow + 6) % 7
 const start = today - mondayOffset * 86400000
 const end = start + 6 * 86400000
 return { today, start, end }
}

export function applicationDeadlineDay(job: Job, now = Date.now()): number {
 const stored = normalizeStatus(job.status || '')
 if (['closed', 'expired', 'result', 'admit_card', 'answer_key', 'syllabus'].includes(stored)) return Infinity
 const today = Date.parse(istToday(now) + 'T00:00:00Z')
 const start = parseNoticeDate(job.startDate)
 const startInFuture = start ? (start.hasTime ? now < start.timestampMs : start.dayMs > today) : stored === 'upcoming'
 if (startInFuture) return Infinity
 const due = parseNoticeDate(job.lastDate)
 return due && !isDeadlinePast(due, now) ? due.dayMs : Infinity
}

export function applicationDeadlineCutoff(job: Job, now = Date.now()): number {
 const stored = normalizeStatus(job.status || '')
 if (['closed', 'expired', 'result', 'admit_card', 'answer_key', 'syllabus'].includes(stored)) return Infinity
 const today = Date.parse(istToday(now) + 'T00:00:00Z')
 const start = parseNoticeDate(job.startDate)
 const startInFuture = start ? (start.hasTime ? now < start.timestampMs : start.dayMs > today) : stored === 'upcoming'
 if (startInFuture) return Infinity
 const due = parseNoticeDate(job.lastDate)
 return due && !isDeadlinePast(due, now) ? due.cutoffMs : Infinity
}

export function isConfirmedUrgency(job: Job, window: 'today' | 'week', now = Date.now()): boolean {
 const due = applicationDeadlineDay(job, now)
 if (!Number.isFinite(due)) return false
 const { today, end } = istWeekRange(now)
 return window === 'today' ? due === today : due >= today && due <= end
}

export function hasConfiguredPreferences(profile: Profile | null): profile is Profile {
 if (!profile || typeof profile !== 'object') return false
 return !!(
  (typeof profile.homeState === 'string' && profile.homeState.trim()) ||
  (Array.isArray(profile.preferredCenters) && profile.preferredCenters.length > 0) ||
  (profile.age !== '' && profile.age !== null && profile.age !== undefined && Number.isFinite(Number(profile.age))) ||
  (typeof profile.qualification === 'string' && profile.qualification.trim()) ||
  (Array.isArray(profile.targetExams) && profile.targetExams.length > 0)
 )
}

export function statusMatches(job: Job, status: string, now = Date.now()): boolean {
 const target = normalizeStatus(status)
 if (!target) return true
 if (target === 'confirmed_open') {
  const stored = normalizeStatus(job.status || '')
  const today = Date.parse(istToday(now) + 'T00:00:00Z')
  const start = parseNoticeDate(job.startDate)
  const startInFuture = start ? (start.hasTime ? now < start.timestampMs : start.dayMs > today) : false
  if (startInFuture) return false
  if (!['active', 'open', 'closing_soon'].includes(stored) && !(stored === 'upcoming' && start)) return false
  const due = parseNoticeDate(job.lastDate)
  return !due || !isDeadlinePast(due, now)
 }
  if (target === 'openings') return ['active', 'open', 'closing_soon', 'upcoming', 'unverified'].includes(normalizeStatus(job.status || ''))
  if (target === 'upcoming') {
   // Effective status: a stored "upcoming" whose timed opening has passed is active now.
   const stored = normalizeStatus(job.status || '')
   if (stored !== 'upcoming') return false
   const start = parseNoticeDate(job.startDate)
   if (!start) return true
   const today = Date.parse(istToday(now) + 'T00:00:00Z')
   return start.hasTime ? now < start.timestampMs : start.dayMs > today
  }
  if (target === 'closing_soon') {
  const stored = normalizeStatus(job.status || '')
  const today = Date.parse(istToday(now) + 'T00:00:00Z')
  const start = parseNoticeDate(job.startDate)
  const startInFuture = start ? (start.hasTime ? now < start.timestampMs : start.dayMs > today) : stored === 'upcoming'
  if (startInFuture) return false
  const due = parseNoticeDate(job.lastDate)
  if (!due) return stored === 'closing_soon' && !job.lastDate?.trim()
  return !['closed', 'expired', 'result', 'admit_card', 'answer_key', 'syllabus'].includes(stored) && !isDeadlinePast(due, now) && due.dayMs <= today + 7 * 86400000
 }
 if (target === 'active') return ['active', 'open'].includes(normalizeStatus(job.status || ''))
 return normalizeStatus(job.status || '') === target
}

export function isExpired(job: Job, now = Date.now()): boolean {
 const due = parseNoticeDate(job.lastDate)
 return due ? isDeadlinePast(due, now) : false
}

export function showUnexpired(job: Job, filters: Filters, now = Date.now()): boolean {
 return !filters.hideExpired || ['result', 'admit_card', 'answer_key', 'syllabus'].includes(normalizeStatus(job.status || '')) || (!['closed', 'expired'].includes(normalizeStatus(job.status || '')) && !isExpired(job, now))
}

export function activeJobCount(jobs: Job[], now = Date.now()): number {
 return jobs.filter(job => !['result', 'admit_card', 'answer_key', 'syllabus', 'expired', 'closed'].includes(normalizeStatus(job.status || '')) && !isExpired(job, now)).length
}

export function findTrendingJob(jobs: Job[], item: TrendingItem): Job | undefined {
 const normalize = (url?: string) => {
  try {
   const parsed = new URL(url || '')
   if (!['http:', 'https:'].includes(parsed.protocol)) return ''
   parsed.hash = ''
   parsed.hostname = parsed.hostname.toLowerCase()
   if (parsed.pathname !== '/') parsed.pathname = parsed.pathname.replace(/\/+$/, '')
   return parsed.href
  } catch { return '' }
 }
 const url = normalize(item.url)
 return url ? jobs.find(job => normalize(job.sourceUrl) === url) : undefined
}

export function isCurrentLoad(loadGeneration: number, currentGeneration: number): boolean { return loadGeneration === currentGeneration }
export type BookmarkMutation = { id: string | number; saved: boolean; sequence: number }

export function reconcileBookmarks(incoming: (string | number)[], mutations: BookmarkMutation[], since: number): (string | number)[] {
 const result = new Map(incoming.map(id => [String(id), id]))
 for (const mutation of mutations) if (mutation.sequence > since) {
  if (mutation.saved) result.set(String(mutation.id), mutation.id)
  else result.delete(String(mutation.id))
 }
 return [...result.values()]
}

export function uniqueJobs(jobs: Job[]): Job[] {
 const seen = new Set<string>()
 return jobs.filter(job => { const id = String(job.id); if (seen.has(id)) return false; seen.add(id); return true })
}

export function reconcileSavedJobs(incoming: Job[], previous: Job[], mutations: BookmarkMutation[], since: number): Job[] {
 const result = new Map(incoming.map(job => [String(job.id), job]))
 const previousById = new Map(previous.map(job => [String(job.id), job]))
 for (const mutation of mutations) if (mutation.sequence > since) {
  const id = String(mutation.id)
  if (!mutation.saved) result.delete(id)
  else if (previousById.has(id)) result.set(id, previousById.get(id)!)
 }
 return [...result.values()]
}

export function jobsForView(jobs: Job[], savedJobs: Job[], includeSaved: boolean): Job[] {
 if (!includeSaved) return jobs
 const savedById = new Map(savedJobs.map(job => [String(job.id), job]))
 return uniqueJobs([...jobs.map(job => pickFresherJob(savedById.get(String(job.id)), job)), ...savedJobs])
}

export function mergeSyncJobs(incoming: Job[], previous: Job[], syncStartedAt: number): Job[] {
 const previousById = new Map(previous.map(job => [String(job.id), job]))
 return uniqueJobs(incoming.map(job => {
  const old = previousById.get(String(job.id))
  return !job.enrichedAt && old?.enrichedAt && Date.parse(old.enrichedAt) >= syncStartedAt && (old.dateModified ?? '') === (job.dateModified ?? '') && (old.stageOneHash ?? '') === (job.stageOneHash ?? '') ? old : job
 }))
}

export function updateJob(jobs: Job[], updated: Job): Job[] {
 return jobs.map(job => String(job.id) === String(updated.id) ? updated : job)
}

export function matchesProfile(job: Job, profile: Profile | null): boolean {
 if (!profile || typeof profile !== 'object') return false
 const qualification = typeof profile.qualification === 'string' ? profile.qualification : ''
 const age = profile.age !== '' && profile.age !== null && profile.age !== undefined && Number.isFinite(Number(profile.age)) ? Number(profile.age) : ''
 const homeState = typeof profile.homeState === 'string' ? profile.homeState : ''
 const targetExams = Array.isArray(profile.targetExams) ? profile.targetExams : []
 return eligibilityMatches(job, qualification, age) &&
   (!homeState || job.state === homeState || job.state === 'All India' || job.level === 'National') &&
   (!targetExams.length || targetExams.some(exam => jobMatchesCategory(job, exam)))
}

export interface ProfileMatchEvaluation {
 score: number | null
 comparableCount: number
 matchedCount: number
 matchedWeight: number
 comparableWeight: number
 missingCriteria: string[]
 note: string
 insufficient: boolean
}

export function evaluateProfileMatch(job: Job, profile: Profile | null): ProfileMatchEvaluation {
 if (!profile || typeof profile !== 'object') {
  return { score: null, comparableCount: 0, matchedCount: 0, matchedWeight: 0, comparableWeight: 0, missingCriteria: [], note: '', insufficient: true }
 }
 const qualification = typeof profile.qualification === 'string' ? profile.qualification.trim() : ''
 const age = profile.age !== '' && profile.age !== null && profile.age !== undefined && Number.isFinite(Number(profile.age)) ? Number(profile.age) : ''
 const homeState = typeof profile.homeState === 'string' ? profile.homeState.trim() : ''
 const targetExams = Array.isArray(profile.targetExams) ? profile.targetExams.filter(Boolean) : []
 const preferredCenters = Array.isArray(profile.preferredCenters) ? profile.preferredCenters.filter(Boolean) : []

 let comparableCount = 0
 let matchedCount = 0
 let comparableWeight = 0
 let matchedWeight = 0
 const missingCriteria: string[] = []

 if (targetExams.length > 0) {
  if (job.category || job.categories?.length) {
   comparableCount++
   comparableWeight += 30
   if (targetExams.some(exam => jobMatchesCategory(job, exam))) {
    matchedCount++
    matchedWeight += 30
   }
  } else {
   missingCriteria.push('category')
  }
 }

 if (homeState) {
  if (job.state || job.level) {
   comparableCount++
   comparableWeight += 25
   if (job.state === homeState || job.state === 'All India' || job.level === 'National') {
    matchedCount++
    matchedWeight += 25
   }
  } else {
   missingCriteria.push('state')
  }
 }

 if (preferredCenters.length > 0) {
  if (job.examCenters?.length) {
   comparableCount++
   comparableWeight += 20
   if (job.examCenters.some(center => preferredCenters.some(preferred => matchesCenter(preferred, center)))) {
    matchedCount++
    matchedWeight += 20
   }
  } else {
   missingCriteria.push('centres')
  }
 }

 if (age !== '') {
  if (job.minAge || job.maxAge) {
   comparableCount++
   comparableWeight += 15
   if ((!job.minAge || age >= job.minAge) && (!job.maxAge || age <= job.maxAge)) {
    matchedCount++
    matchedWeight += 15
   }
  } else {
   missingCriteria.push('age')
  }
 }

 if (qualification) {
  if (job.qualification?.length) {
   comparableCount++
   comparableWeight += 10
    if (qualificationMatches(job.qualification, qualification)) {
    matchedCount++
    matchedWeight += 10
   }
  } else {
   missingCriteria.push('qualification')
  }
 }

 const score = comparableWeight > 0 ? Math.round((matchedWeight / comparableWeight) * 100) : null
 const insufficient = comparableCount === 0
 const note = insufficient
  ? (missingCriteria.length ? `notice omits ${missingCriteria.join(', ')}` : 'no comparable criteria')
  : `${matchedCount}/${comparableCount} checked${missingCriteria.length > 0 ? ` · omits ${missingCriteria.join(', ')}` : ''}`

 return { score, comparableCount, matchedCount, matchedWeight, comparableWeight, missingCriteria, note, insufficient }
}

export function computeMatchScore(job: Job, profile: Profile | null): number {
 return evaluateProfileMatch(job, profile).score ?? 0
}

export function rankForYou(jobs: Job[], profile: Profile | null): Job[] {
 const strict = jobs.filter(job => matchesProfile(job, profile))
 return (strict.length ? strict : jobs).slice().sort((a, b) => {
  const evalA = evaluateProfileMatch(a, profile)
  const evalB = evaluateProfileMatch(b, profile)
  return (evalB.score ?? -1) - (evalA.score ?? -1) || evalB.matchedWeight - evalA.matchedWeight || evalB.comparableCount - evalA.comparableCount
 })
}

function roadmapNoticeSelection(
 liveJobs: Job[],
 query: string,
 roadmap?: Pick<ExamRoadmap, 'id' | 'name' | 'noticeQuery' | 'noticeAliases' | 'category' | 'isFallback'>,
 activeJob?: Job | null,
): { search: string; fallback?: { category: string; label: string } } {
 const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
 const tokenPhraseMatch = (job: Job, candidate: string): boolean => {
  const trimmed = candidate.trim()
  if (!trimmed) return false
  const haystack = [job.title, job.organization].filter(Boolean).join(' ')
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRe(trimmed)}(?:$|[^\\p{L}\\p{N}])`, 'iu')
  if (!re.test(haystack)) return false
  if (roadmap?.category && !jobMatchesCategory(job, roadmap.category)) {
   // Guard against homonyms across commissions (e.g. "Civil Services" under BPSC vs UPSC).
   const orgPrefix = roadmap.noticeQuery.split(/\s+/)[0]
   if (orgPrefix && !new RegExp(`\\b${escapeRe(orgPrefix)}\\b`, 'i').test(haystack)) return false
  }
  return true
 }

 if (roadmap?.isFallback && activeJob) {
  const exactActive = liveJobs.some(j => String(j.id) === String(activeJob.id) || tokenPhraseMatch(j, activeJob.title))
  if (exactActive) return { search: activeJob.title }
 }

 const candidates = [query, ...(roadmap?.noticeAliases ?? [])].filter(Boolean)
 const matchingTerm = candidates.find(term => liveJobs.some(job => tokenPhraseMatch(job, term)))
 if (matchingTerm) {
  return { search: matchingTerm }
 }
 // Never silently broaden an exam-specific roadmap to its whole category; surface the
 // broader fallback explicitly so the user opts in to the wider scope.
 if (roadmap?.category && liveJobs.some(job => jobMatchesCategory(job, roadmap.category!))) {
  return { search: query, fallback: { category: roadmap.category, label: roadmap.name } }
 }
 return { search: query }
}

export function selectRoadmapNoticeFilters(
 liveJobs: Job[],
 query: string,
 roadmap?: Pick<ExamRoadmap, 'id' | 'name' | 'noticeQuery' | 'noticeAliases' | 'category' | 'isFallback'>,
 activeJob?: Job | null,
): Partial<Filters> {
 return { search: roadmapNoticeSelection(liveJobs, query, roadmap, activeJob).search }
}

export function roadmapCategoryFallback(
 liveJobs: Job[],
 query: string,
 roadmap?: Pick<ExamRoadmap, 'id' | 'name' | 'noticeQuery' | 'noticeAliases' | 'category' | 'isFallback'>,
 activeJob?: Job | null,
): { category: string; label: string } | null {
 return roadmapNoticeSelection(liveJobs, query, roadmap, activeJob).fallback ?? null
}

// Opting into the broader category must replace the exam-specific search: keeping
// the retained search would exclude the wider category's notices (0 results).
export function applyRoadmapCategoryFallback(filters: NoticeFilters, fallback: { category: string }): NoticeFilters {
 return { ...filters, search: '', category: fallback.category, categories: [fallback.category] }
}

type ViewId = 'all' | 'state' | 'forYou' | 'saved' | 'roadmaps'
type NoticeScope = 'all' | 'state' | 'forYou'

export function AppInner() {
 const { t, lang, setLang } = useI18n()
 const [filters, setFilters] = useState(readFilters)
 const [jobs, setJobs] = useState<Job[]>([])
 const [savedJobs, setSavedJobs] = useState<Job[]>([])
 const [savedJobsLoaded, setSavedJobsLoaded] = useState(false)
 const [meta, setMeta] = useState<Meta>({})
 const [bookmarks, setBookmarks] = useState<(string | number)[]>([])
 const [profile, setProfile] = useState<Profile | null>(null)
 const [loading, setLoading] = useState(true)
 const [error, setError] = useState('')
 const [notice, setNotice] = useState('')
 const [syncStatus, setSyncStatus] = useState<SyncAnnouncement>(null)
 const [selected, setSelected] = useState<Job | null>(null)
 const [roadmapJob, setRoadmapJob] = useState<Job | null>(null)
 const [profileOpen, setProfileOpen] = useState(false)
 const [drawer, setDrawer] = useState(false)
 const [drawerAgeInvalid, setDrawerAgeInvalid] = useState(false)
 const [paletteOpen, setPaletteOpen] = useState(false)
 const [paletteLoaded, setPaletteLoaded] = useState(false)
 const [syncing, setSyncing] = useState(false)
 const [view, setView] = useState<ViewId>('all')
 const [showOtherForYou, setShowOtherForYou] = useState(false)
 const [modalBookmarkError, setModalBookmarkError] = useState('')
 const [visibleCount, setVisibleCount] = useState(24)
 const [moreCategoriesOpen, setMoreCategoriesOpen] = useState(false)
 const [ageOpen, setAgeOpen] = useState(false)
 const [ageDraft, setAgeDraft] = useState(() => readFilters().age)
 const [ageError, setAgeError] = useState('')
 const [roadmapFallback, setRoadmapFallback] = useState<{ category: string; label: string } | null>(null)
 const reduced = useReducedMotion()

 // Lazy screens are recreated on retry so a failed chunk download can be re-attempted
 // (React caches rejected lazy imports per component type).
 const [lazyRetryToken, setLazyRetryToken] = useState(0)
 const handleLazyRetry = () => setLazyRetryToken(token => token + 1)
 const RoadmapHub = useMemo(() => lazy(() => import('./components/RoadmapHub')), [lazyRetryToken])
 const CommandPalette = useMemo(() => lazy(() => import('./components/CommandPalette')), [lazyRetryToken])
 const JobDetailModal = useMemo(() => lazy(() => import('./components/JobDetailModal')), [lazyRetryToken])
 const ProfileModal = useMemo(() => lazy(() => import('./components/ProfileModal')), [lazyRetryToken])

 const profileMutationGeneration = useRef(0)
 const pendingBookmarks = useRef(new Set<string>())
 const bookmarkMutations = useRef<BookmarkMutation[]>([])
 const bookmarkSequence = useRef(0)
 const syncGeneration = useRef(0)
 const syncCommitted = useRef(0)
 const bookmarksSyncCommitted = useRef(0)
 const [generation, setGeneration] = useState(0)
 const [nowTick, setNowTick] = useState(() => Date.now())
 const lastRefreshAt = useRef(Date.now())
 const storageGeneration = useRef(0)
 const savedReturnFiltersRef = useRef<{ view: NoticeScope; filters: NoticeFilters } | null>(null)

 const drawerRef = useRef<HTMLDialogElement>(null)
 const drawerTriggerRef = useRef<HTMLButtonElement | null>(null)
 const pendingDrawerAfterRender = useRef(false)
 const viewRef = useRef<ViewId>(view)
 viewRef.current = view
 const noticeScopeRef = useRef<NoticeScope>('all')
 if (view === 'all' || view === 'state' || view === 'forYou') noticeScopeRef.current = view
 const pendingScrollTarget = useRef<'opportunities' | 'roadmap-view' | null>(null)
 const quickExamsRef = useRef<HTMLDivElement>(null)
 const [canScrollExams, setCanScrollExams] = useState(false)
 const moreCategoriesRef = useRef<HTMLDivElement>(null)
 const ageControlRef = useRef<HTMLDivElement>(null)
 const ageTriggerRef = useRef<HTMLButtonElement>(null)
 const ageInputRef = useRef<HTMLInputElement>(null)

 useEffect(() => {
  setAgeDraft(filters.age)
 }, [filters.age])

 useEffect(() => {
  setModalBookmarkError('')
 }, [selected?.id])

 useEffect(() => {
  setShowOtherForYou(false)
 }, [view, filters, profile])

 const scrollToElement = (id: 'opportunities' | 'roadmap-view') => {
  const target = document.getElementById(id)
  if (!target) return false
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  return true
 }

 const scheduleScroll = (id: 'opportunities' | 'roadmap-view') => {
  pendingScrollTarget.current = id
 }

 useEffect(() => {
  const targetId = pendingScrollTarget.current
  if (!targetId) return
  if (scrollToElement(targetId)) pendingScrollTarget.current = null
 }, [view, filters, reduced])

 useEffect(() => {
  if (view === 'roadmaps') return
  const el = quickExamsRef.current
  if (!el) return
  const update = () => setCanScrollExams(el.scrollWidth - el.clientWidth - el.scrollLeft > 4)
  update()
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
  observer?.observe(el)
  return () => observer?.disconnect()
 }, [view])

 useEffect(() => {
  if (view !== 'roadmaps' && pendingDrawerAfterRender.current) {
   pendingDrawerAfterRender.current = false
   setDrawer(true)
  }
 }, [view])

 useEffect(() => {
  if (!drawer || !drawerRef.current) return
  const dialog = drawerRef.current
  const trigger = drawerTriggerRef.current
  const mobile = window.matchMedia('(max-width: 767px)')
  const closeOnDesktop = () => {
   if (!mobile.matches) setDrawer(false)
  }
  if (!mobile.matches) {
   closeOnDesktop()
   return
  }
  const previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  dialog.showModal()
  mobile.addEventListener('change', closeOnDesktop)
  return () => {
   mobile.removeEventListener('change', closeOnDesktop)
   if (dialog.open) dialog.close()
   document.body.style.overflow = previousOverflow
   trigger?.focus({ preventScroll: true })
  }
 }, [drawer])

 useEffect(() => {
  if (!ageOpen && !moreCategoriesOpen) return
  const onPointerDown = (event: PointerEvent) => {
   const target = event.target as Node | null
   if (ageOpen && ageControlRef.current && target && !ageControlRef.current.contains(target)) {
    setAgeOpen(false)
   }
   if (moreCategoriesOpen && moreCategoriesRef.current && target && !moreCategoriesRef.current.contains(target)) {
    setMoreCategoriesOpen(false)
   }
  }
  const onKeyDown = (event: KeyboardEvent) => {
   if (event.key === 'Escape') {
    if (ageOpen) {
     setAgeOpen(false)
     ageTriggerRef.current?.focus({ preventScroll: true })
    }
    if (moreCategoriesOpen) setMoreCategoriesOpen(false)
   }
  }
  document.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKeyDown)
  return () => {
   document.removeEventListener('pointerdown', onPointerDown)
   window.removeEventListener('keydown', onKeyDown)
  }
 }, [ageOpen, moreCategoriesOpen])

 useEffect(() => {
  if (ageOpen) ageInputRef.current?.focus()
 }, [ageOpen])

 useEffect(() => {
  let active = true
  const onStorage = (event: StorageEvent) => {
   if (event.key !== null && !event.key.startsWith('bharat-exam-radar:bookmarks')) return
   const storageVersion = ++storageGeneration.current
   const start = ++bookmarkSequence.current
   bookmarksSyncCommitted.current++
   setBookmarks(api.localBookmarks())
   void api.savedJobs().then(snapshots => {
    if (active && storageVersion === storageGeneration.current) setSavedJobs(old => reconcileSavedJobs(snapshots, old, bookmarkMutations.current.slice(), start))
   }).catch(() => {})
  }
  window.addEventListener('storage', onStorage)
  return () => { active = false; window.removeEventListener('storage', onStorage) }
 }, [])

 const loadData = useCallback(async (isRetry = false) => {
  const profileLoadGeneration = profileMutationGeneration.current
  const loadGeneration = syncCommitted.current
  const bookmarksLoadGeneration = bookmarksSyncCommitted.current
  const storageLoadGeneration = storageGeneration.current
  const bookmarkStart = bookmarkSequence.current
  if (isRetry) {
   setLoading(true)
   setError('')
   setNotice('')
  }
  const loadSnapshots = async () => {
   try {
    const snapshots = await api.savedJobs()
    if (isCurrentLoad(loadGeneration, syncCommitted.current) && storageLoadGeneration === storageGeneration.current) {
     setSavedJobs(old => reconcileSavedJobs(snapshots, old, bookmarkMutations.current.slice(), bookmarkStart))
    }
   } catch {
    if (isCurrentLoad(loadGeneration, syncCommitted.current)) setNotice('Saved snapshots could not be refreshed.')
   } finally { setSavedJobsLoaded(true) }
  }
  setBookmarks(reconcileBookmarks(api.localBookmarks(), bookmarkMutations.current, bookmarkStart))
  void loadSnapshots()
  const jobsPromise = api.jobs()
  const bookmarksPromise = api.bookmarks()
  void bookmarksPromise.then(b => {
   if (isCurrentLoad(bookmarksLoadGeneration, bookmarksSyncCommitted.current)) setBookmarks(reconcileBookmarks(Array.isArray(b) ? b : b.bookmarks, bookmarkMutations.current, bookmarkStart))
  }).catch(() => {
   if (isCurrentLoad(bookmarksLoadGeneration, bookmarksSyncCommitted.current)) setNotice('Could not load server bookmarks. Showing locally saved notices.')
  })
  void Promise.allSettled([jobsPromise, bookmarksPromise]).then(async ([j]) => {
   if (j.status === 'fulfilled' && isCurrentLoad(loadGeneration, syncCommitted.current)) {
    try { await api.mergeSavedJobs(j.value); await loadSnapshots() }
    catch { if (isCurrentLoad(loadGeneration, syncCommitted.current)) setNotice('Saved snapshots could not be refreshed.') }
   }
  })
  try {
   const [j, m, p] = await Promise.allSettled([jobsPromise, api.meta(), api.profile()])
   const mergedJobs = j.status === 'fulfilled' ? j.value : null
   if (isCurrentLoad(loadGeneration, syncCommitted.current)) {
    if (mergedJobs) { setJobs(uniqueJobs(mergedJobs)); lastRefreshAt.current = Date.now(); setError('') }
    else setError('Could not load opportunities. Check that the API is running, then refresh.')
    if (m.status === 'fulfilled') setMeta(m.value)
   }
   if (p.status === 'fulfilled' && p.value && profileLoadGeneration === profileMutationGeneration.current) {
    const raw = p.value
    const loaded: Profile = {
     ...emptyProfile,
     homeState: typeof raw.homeState === 'string' ? raw.homeState : '',
     preferredCenters: Array.isArray(raw.preferredCenters) ? raw.preferredCenters : [],
     age: raw.age !== '' && raw.age !== null && raw.age !== undefined && Number.isFinite(Number(raw.age)) ? Number(raw.age) : '',
     qualification: typeof raw.qualification === 'string' ? raw.qualification : '',
     targetExams: Array.isArray(raw.targetExams) ? raw.targetExams : [],
    }
    setProfile(loaded)
    if (viewRef.current === 'state' && loaded.homeState) {
     setFilters(current => current.state ? current : { ...current, state: loaded.homeState })
    }
   }
  } catch {
   if (isCurrentLoad(loadGeneration, syncCommitted.current)) setError('Could not load opportunities. Check that the API is running, then refresh.')
  } finally { setLoading(false) }
 }, [])

 useEffect(() => {
  void loadData(false)
 }, [loadData])

 useEffect(() => {
  const now = Date.now()
  let nextBoundary = Date.parse(istToday(now) + 'T00:00:00Z') + 86400000 - 330 * 60000
  for (const job of [...jobs, ...savedJobs]) {
   for (const rawDate of [job.startDate, job.lastDate]) {
    const parsed = parseNoticeDate(rawDate)
    if (parsed?.hasTime && parsed.timestampMs > now) {
     nextBoundary = Math.min(nextBoundary, parsed.timestampMs + 25)
    }
   }
  }
  const delay = Math.min(2_147_483_647, Math.max(1, nextBoundary - now))
  const timeout = setTimeout(() => setNowTick(Date.now()), delay)
  return () => clearTimeout(timeout)
 }, [nowTick, jobs, savedJobs])

 useEffect(() => {
  const syncClockAndStaleData = () => {
   const now = Date.now()
   setNowTick(now)
   if (document.visibilityState === 'visible' && now - lastRefreshAt.current > 5 * 60_000) {
    lastRefreshAt.current = now
    void loadData(false)
   }
  }
  document.addEventListener('visibilitychange', syncClockAndStaleData)
  window.addEventListener('focus', syncClockAndStaleData)
  window.addEventListener('pageshow', syncClockAndStaleData)
  return () => {
   document.removeEventListener('visibilitychange', syncClockAndStaleData)
   window.removeEventListener('focus', syncClockAndStaleData)
   window.removeEventListener('pageshow', syncClockAndStaleData)
  }
 }, [loadData])

 useEffect(() => {
  if (paletteLoaded) return
  const onPreMountKey = (event: KeyboardEvent) => {
   if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !drawerRef.current?.open) {
    event.preventDefault()
    setPaletteLoaded(true)
    setPaletteOpen(true)
   }
  }
  document.addEventListener('keydown', onPreMountKey)
  return () => document.removeEventListener('keydown', onPreMountKey)
 }, [paletteLoaded])

 useEffect(() => {
  const onSlashKey = (event: KeyboardEvent) => {
   if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
   if (drawerRef.current?.open || selected || profileOpen) return
   const target = event.target as HTMLElement | null
   if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
   event.preventDefault()
   setPaletteOpen(true)
  }
  document.addEventListener('keydown', onSlashKey)
  return () => document.removeEventListener('keydown', onSlashKey)
 }, [selected, profileOpen])

 useEffect(() => {
  const q = new URLSearchParams()
  if (filters.urgency) q.set('urgency', filters.urgency)
  if (filters.search) q.set('search', filters.search)
  if (filters.level !== 'All') q.set('level', filters.level)
  if (filters.state) q.set('state', filters.state)
  const activeCat = selectedCategory(filters)
  if (activeCat) q.set('category', activeCat)
  if (!filters.includeNational) q.set('includeNational', 'false')
  filters.centers.forEach(center => q.append('center', center))
  if (filters.qualification) q.set('qualification', filters.qualification)
  if (filters.reservation && filters.reservation !== 'General') q.set('reservation', filters.reservation)
  if (filters.women) q.set('women', filters.women)
  const validAge = normalizeAgeParam(filters.age)
  if (validAge) q.set('age', validAge)
  if (filters.status) q.set('status', filters.status)
  if (filters.sort !== 'Latest') q.set('sort', filters.sort)
  if (filters.bookmarked) q.set('bookmarked', 'true')
  if (!filters.hideExpired) q.set('hideExpired', 'false')
  const query = q.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${query ? '?' + query : ''}${window.location.hash}`)
 }, [filters])

 useEffect(() => {
  const onPop = () => setFilters(readFilters())
  window.addEventListener('popstate', onPop)
  return () => window.removeEventListener('popstate', onPop)
 }, [])

 useEffect(() => {
  if (!selected && !profileOpen) return
  const onKey = (e: KeyboardEvent) => {
   if (e.key === 'Escape') { setSelected(null); setProfileOpen(false) }
  }
  window.addEventListener('keydown', onKey)
  return () => window.removeEventListener('keydown', onKey)
 }, [selected, profileOpen])

 const hasCenters = !!meta.examCenters?.length || jobs.some(j => !!j.examCenters?.length)
 const hasDeadlines = jobs.some(j => Number.isFinite(applicationDeadlineCutoff(j, nowTick)))
 const activeCategory = selectedCategory(filters)
 const normStatus = normalizeStatus(filters.status)
 const validFilterAge = normalizeAgeParam(filters.age)
 const filterAgeNumber = validFilterAge ? Number(validFilterAge) : ''
 const isSecondaryCategoryActive = (secondaryCategories as readonly string[]).includes(activeCategory)

 const configuredProfile = hasConfiguredPreferences(profile)

 const { filtered, urgencyCounts, forYouStrictCount, forYouOtherCount } = useMemo(() => {
  const term = filters.search.trim().toLowerCase()
  const now = Math.max(nowTick, Date.now())
  const baseCandidates = jobsForView(jobs, savedJobs, view === 'saved' || filters.bookmarked).filter(j => (
   fuzzySearchMatch(j, term) &&
   (filters.level === 'All' || j.level === filters.level) &&
   (!filters.state || j.state === filters.state || (filters.includeNational && j.level === 'National')) &&
   (!activeCategory || jobMatchesCategory(j, activeCategory)) &&
   (!filters.reservation || filters.reservation === 'General' || ageRelaxationYears(filters.reservation, j.ageRelaxation) > 0) &&
   (!filters.women || (filters.women === 'friendly' ? (j.womenFriendly || j.womenOnly) : !!j.womenOnly)) &&
   (view !== 'saved' || bookmarks.some(id => String(id) === String(j.id))) &&
   (!filters.centers.length || filters.centers.some(center => j.examCenters?.some(value => matchesCenter(center, value)))) &&
   explicitEligibilityMatches(j, filters.qualification, filterAgeNumber) &&
   (!filters.bookmarked || bookmarks.some(id => String(id) === String(j.id)))
  ))
  const scopedOpenings = baseCandidates.filter(j => showUnexpired(j, filters, now))
  const expiringToday = scopedOpenings.filter(job => isConfirmedUrgency(job, 'today', now))
  const closingThisWeek = scopedOpenings.filter(job => isConfirmedUrgency(job, 'week', now))
  const urgencyCounts = { today: expiringToday.length, week: closingThisWeek.length }
  const matching = filters.urgency === 'today'
   ? expiringToday
   : filters.urgency === 'week'
    ? closingThisWeek
    : scopedOpenings.filter(j => statusMatches(j, filters.status, now))

  let forYouStrictCount = 0
  let forYouOtherCount = 0
  let filtered: Job[]
  if (view === 'forYou') {
   if (configuredProfile) {
    const strict = matching.filter(job => matchesProfile(job, profile))
    forYouStrictCount = strict.length
    forYouOtherCount = matching.length
    filtered = strict.length
     ? rankForYou(strict, profile)
     : (showOtherForYou ? rankForYou(matching, profile) : [])
   } else {
    filtered = matching.slice().sort((a, b) => (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0))
   }
  } else {
   filtered = matching.slice().sort((a, b) => !normStatus && filters.sort === 'Latest'
    ? (Number(['result', 'admit_card', 'answer_key', 'syllabus'].includes(normalizeStatus(a.status || ''))) - Number(['result', 'admit_card', 'answer_key', 'syllabus'].includes(normalizeStatus(b.status || '')))) || ((b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0))
    : filters.sort === 'Closing Soonest'
     ? (applicationDeadlineCutoff(a, now) - applicationDeadlineCutoff(b, now))
     : filters.sort === 'Most Vacancies'
      ? (b.vacancies || 0) - (a.vacancies || 0)
      : (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0))
  }
  return { filtered, urgencyCounts, forYouStrictCount, forYouOtherCount }
 }, [jobs, savedJobs, filters, activeCategory, normStatus, filterAgeNumber, bookmarks, view, profile, configuredProfile, showOtherForYou, nowTick])

 useEffect(() => setVisibleCount(24), [filters, view, profile])
 useEffect(() => {
  if (!drawerRef.current?.open && !loading && (!error || view === 'saved') && filtered.length === 0) {
   document.getElementById('opportunities')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  }
 }, [filters, view, loading, error, filtered.length, reduced])

 const stateBaseline = profile?.homeState || ''
 const statePickerNeeded = view === 'state' && !profile?.homeState && !filters.state
 const matchScope = [filters.qualification || null, (filters.state && filters.state !== 'All India' ? filters.state : null)].filter(Boolean)
 const baseline = view === 'state' && stateBaseline ? { ...defaultFilters, state: stateBaseline }
  : view === 'saved' ? { ...defaultFilters, hideExpired: false } : defaultFilters
 const clearFilters = () => setFilters(baseline)
 const updateSidebarFilters = (next: NoticeFilters) => {
  const nextCat = selectedCategory(next)
  setFilters({ ...next, category: nextCat, categories: nextCat ? [nextCat] : [] })
 }
 const activeFilters = getActiveFilters(filters, updateSidebarFilters, baseline)
 const resultsLoading = loading && !(view === 'saved' && savedJobsLoaded)

 const selectCategory = (category: string) => {
  setFilters(current => {
   const currentCat = selectedCategory(current)
   const nextCat = currentCat === category ? '' : category
   return { ...current, category: nextCat, categories: nextCat ? [nextCat] : [] }
  })
 }

 const selectUrgencyWindow = (window: 'today' | 'week') => {
  setFilters(current => ({
   ...current,
   urgency: current.urgency === window && !normalizeStatus(current.status) ? undefined : window,
   status: '',
  }))
 }

 const applyCardUrgency = (window: 'today' | 'week') => {
  setFilters(current => ({
   ...current,
   urgency: window,
   status: '',
  }))
 }

 const selectStatusTab = (targetStatus: 'admit_card' | 'result') => {
  setFilters(current => {
   const currentlyActive = !current.urgency && normalizeStatus(current.status) === targetStatus
   return {
    ...current,
    urgency: undefined,
    status: currentlyActive ? '' : targetStatus,
   }
  })
 }

 const clearStatusBar = () => setFilters(current => ({ ...current, urgency: undefined, status: '' }))

 const toggleQualification = (qual: string) => {
  setFilters(current => ({ ...current, qualification: current.qualification === qual ? '' : qual }))
 }

 const applyAgeFilter = (raw: string) => {
  const trimmed = raw.trim()
  if (!trimmed) {
   setAgeError('')
   setFilters(current => ({ ...current, age: '' }))
   setAgeOpen(false)
   return
  }
  const normalized = normalizeAgeParam(trimmed)
  if (!normalized) {
   setAgeError('Enter a whole age between 16 and 100.')
   ageInputRef.current?.focus()
   return
  }
  setAgeError('')
  setFilters(current => ({ ...current, age: normalized }))
  setAgeOpen(false)
  ageTriggerRef.current?.focus({ preventScroll: true })
 }

 const savedCount = jobsForView(jobs, savedJobs, true).filter(job => bookmarks.some(id => String(id) === String(job.id))).length
 const confirmedWeekKpi = loading || (error && jobs.length === 0)
  ? null
  : jobs.filter(job => isConfirmedUrgency(job, 'week', nowTick)).length
 const stats = [['Active New Jobs', activeJobCount(jobs, nowTick)], ['Closing This Week', confirmedWeekKpi], ['Total Vacancies', meta.kpis?.totalVacancies ?? meta.totalVacancies], ['Portals Live', meta.kpis?.portalsLive ?? meta.portalsSynced]] as const

 const onOpenPalette = () => {
  setAgeOpen(false)
  setMoreCategoriesOpen(false)
  setDrawer(false)
  setPaletteLoaded(true)
  setPaletteOpen(true)
 }

 const switchView = (id: ViewId) => {
  setAgeOpen(false)
  setMoreCategoriesOpen(false)
  if (id === 'saved') {
   if (view !== 'saved') {
    savedReturnFiltersRef.current = {
     view: noticeScopeRef.current,
     filters: { ...filters, hideExpired: filters.hideExpired !== false },
    }
   }
   setView('saved')
   setFilters({ ...defaultFilters, hideExpired: false })
   scheduleScroll('opportunities')
   return
  }
  savedReturnFiltersRef.current = null
  setView(id)
  setFilters(current => {
   if (id === 'state') {
    return { ...defaultFilters, state: profile?.homeState || current.state || '', hideExpired: true }
   }
   return { ...defaultFilters, hideExpired: true }
  })
  scheduleScroll(id === 'roadmaps' ? 'roadmap-view' : 'opportunities')
 }

 const returnToNoticeFeed = () => {
  setAgeOpen(false)
  setMoreCategoriesOpen(false)
  if (view === 'saved') {
   const savedSnapshot = savedReturnFiltersRef.current
   savedReturnFiltersRef.current = null
   if (savedSnapshot) {
    setView(savedSnapshot.view)
    setFilters({ ...savedSnapshot.filters, hideExpired: true })
   } else {
    setView(noticeScopeRef.current)
    setFilters({ ...defaultFilters, hideExpired: true })
   }
   scheduleScroll('opportunities')
   return
  }
  if (view === 'roadmaps') {
   setView(noticeScopeRef.current)
   setFilters(current => ({ ...current, hideExpired: true }))
   scheduleScroll('opportunities')
   return
  }
  scrollToElement('opportunities')
 }

 const switchNoticeScope = (scope: NoticeScope) => {
  savedReturnFiltersRef.current = null
  setView(scope)
  setFilters(current => {
   if (scope === 'state') return { ...current, state: profile?.homeState || current.state || '', hideExpired: true }
   if (view === 'state') return { ...current, state: '', hideExpired: true }
   return { ...current, hideExpired: true }
  })
 }

 const openDrawerFrom = (trigger: HTMLButtonElement | null) => {
  drawerTriggerRef.current = trigger
  setAgeOpen(false)
  setMoreCategoriesOpen(false)
  setDrawerAgeInvalid(false)
  if (view === 'roadmaps') {
   pendingDrawerAfterRender.current = true
   setView(noticeScopeRef.current)
   return
  }
  setDrawer(true)
 }

 const bookmark = async (job: Job, fromModal = false) => {
  const id = String(job.id)
  if (pendingBookmarks.current.has(id)) return
  pendingBookmarks.current.add(id)
  const saved = bookmarks.some(bid => String(bid) === String(job.id))
  try {
   if (saved) await api.removeBookmark(job.id)
   else await api.saveBookmark(job.id, job)
   const mutation = { id: job.id, saved: !saved, sequence: ++bookmarkSequence.current }
   bookmarkMutations.current.push(mutation)
   setBookmarks(old => reconcileBookmarks(old, [mutation], 0))
   setSavedJobs(old => saved ? old.filter(item => String(item.id) !== String(job.id)) : uniqueJobs([job, ...old]))
   setNotice('')
   setModalBookmarkError('')
  } catch {
   const message = 'Could not update bookmark. Please try again.'
   if (fromModal) setModalBookmarkError(message)
   else setNotice(message)
  } finally { pendingBookmarks.current.delete(id) }
 }

 const sync = async () => {
  const storageStart = storageGeneration.current
  const syncStartedAt = Date.now()
  const bookmarkStart = bookmarkSequence.current
  const syncId = ++syncGeneration.current
  let committed = false
  setGeneration(syncGeneration.current)
  setSyncing(true)
  setSyncStatus(null)
  setNotice('')
  try {
   const result = await api.sync()
   if (syncId !== syncGeneration.current) return
   const [jobsResult, metaResult, bookmarksResult] = await Promise.allSettled([api.jobs(), api.meta(), api.bookmarks()])
   if (syncId !== syncGeneration.current) return
   if (jobsResult.status === 'rejected') throw jobsResult.reason
   if (metaResult.status === 'rejected') throw metaResult.reason
   let j = jobsResult.value
   const m = metaResult.value
   let snapshots: Job[] | null = null
   try { j = await api.mergeSavedJobs(j); snapshots = await api.savedJobs() } catch {}
   if (syncId !== syncGeneration.current) return
   syncGeneration.current++
   setGeneration(syncGeneration.current)
   syncCommitted.current++
   committed = true
   const mutations = bookmarkMutations.current.slice()
   if (snapshots !== null && storageStart === storageGeneration.current) setSavedJobs(old => reconcileSavedJobs(snapshots, old, mutations, bookmarkStart))
   setJobs(old => mergeSyncJobs(j, old, syncStartedAt))
   if (bookmarksResult.status === 'fulfilled' && storageStart === storageGeneration.current) {
    bookmarksSyncCommitted.current++
    const b = bookmarksResult.value
    setBookmarks(reconcileBookmarks(Array.isArray(b) ? b : b.bookmarks, bookmarkMutations.current, bookmarkStart))
   }
   setError('')
   setSelected(old => old ? mergeSyncJobs(j, [old], syncStartedAt).find(job => String(job.id) === String(old.id)) || null : null)
   const statuses = result.portalStatuses
   setMeta({ ...m, portals: statuses.map(p => ({ name: p.name, status: p.status, lastSynced: p.lastSyncedAt, error: p.error, fetchedCount: p.fetchedCount })) })
   const ok = statuses.filter(p => p.status === 'ok').length
   const snapshotWarn = snapshots === null ? '; saved snapshots could not be refreshed' : ''
   setSyncStatus(ok === statuses.length && ok > 0
    ? { tone: 'ok', text: `Sync complete${snapshotWarn}` }
    : ok > 0
     ? { tone: 'error', text: `Sync partially failed${snapshotWarn}` }
     : { tone: 'error', text: `Sync failed${snapshotWarn}` })
  } catch {
   if (syncId === syncGeneration.current) {
    setSyncStatus({ tone: 'error', text: 'Sync failed; try again' })
   }
  } finally {
   if (syncGeneration.current === syncId || (committed && syncGeneration.current === syncId + 1)) setSyncing(false)
  }
 }

 const isAllStatusActive = !filters.urgency && !normStatus

 return <>
  <GridBackground />
  <header className="sticky-header">
   <div className="header wrap">
    <h1 className="sr-only">Bharat Exam Radar — All-India competitive exam and govt job notices</h1>
    <a href="#top" className="brand" onClick={() => { if (view === 'roadmaps') switchView('all') }}>
     <span className="brand-icon"><Radar size={20} /></span>
     <span>BHARAT <b>EXAM RADAR</b></span>
    </a>
    <nav className="view-tabs" aria-label="Notice views">
     {(['all', 'state', 'forYou', 'saved', 'roadmaps'] as const).map(id => {
       const label = t(id === 'all' ? 'allNotices' : id === 'state' ? 'myState' : id === 'forYou' ? 'forYou' : id === 'saved' ? 'saved' : 'roadmaps')
       return (
      <button
       key={id}
       type="button"
       className={view === id ? 'active' : ''}
       aria-current={view === id ? 'page' : undefined}
       style={{ color: view === id ? '#020617' : '#aab4c1' }}
       onClick={() => switchView(id)}
      >
       {view === id && <motion.span className="tab-indicator" style={{ backgroundColor: '#fbbf24' }} layoutId="view-tab" transition={{ type: 'spring', stiffness: 320, damping: 28 }} />}
       <span>{label}{id === 'saved' && ` (${savedCount})`}</span>
      </button>
       )
     })}
    </nav>
    <div className="header-actions">
     <button type="button" className="profile-button header-search" aria-keyshortcuts="Meta+K Control+K" onClick={onOpenPalette}>
      <Search size={15} aria-hidden="true" />
      <span>{t('search')}<span className="search-shortcut"> / ⌘K</span></span>
     </button>
     <button type="button" className="profile-button header-preferences" aria-label="Preferences" onClick={() => { setAgeOpen(false); setMoreCategoriesOpen(false); setProfileOpen(true) }}>
      <UserRound size={16} aria-hidden="true" /> <span>{t('preferences')}</span>
     </button>
     <button
      type="button"
      className="lang-toggle"
      aria-label={lang === 'en' ? 'Switch to Hindi' : 'Switch to English'}
      onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
     >
      {lang === 'en' ? 'EN' : 'हिन्'}
     </button>
    </div>
   </div>
  </header>

  <main id="top">
   {view !== 'roadmaps' && (
    <div className="feed-controls-area">
     {/* Qualify-first bar: one-tap qualification, age, and state matching */}
     <div className="qualify-bar wrap" ref={ageControlRef}>
      <div className="qualify-bar-head">
       <span className="qualify-bar-title">{t('qualifyTitle')}</span>
       {matchScope.length > 0 && (
        <span className="qualify-bar-summary">
         {matchScope.join(' · ')} · <strong>{filtered.length}</strong> {t('found')}
        </span>
       )}
      </div>
      <div className="qualify-chips" role="group" aria-label="Qualification quick filters">
       {quickQualifications.map(qual => (
        <button
         type="button"
         key={qual}
         className="elig-pill"
         aria-pressed={filters.qualification === qual}
         onClick={() => toggleQualification(qual)}
        >
         {qual}
        </button>
       ))}
       {filters.qualification && !(quickQualifications as readonly string[]).includes(filters.qualification) && (
        <button
         type="button"
         className="elig-pill"
         aria-pressed="true"
         aria-label={`Remove ${filters.qualification} qualification filter`}
         onClick={() => setFilters(current => ({ ...current, qualification: '' }))}
        >
         {filters.qualification} ×
        </button>
       )}
       <div className="age-anchor">
        <button
         type="button"
         ref={ageTriggerRef}
         className={`elig-pill${validFilterAge ? ' active-age' : ''}`}
         aria-expanded={ageOpen}
         aria-pressed={!!validFilterAge}
         aria-controls="eligibility-age-popover"
         onClick={() => { setMoreCategoriesOpen(false); setAgeError(''); setAgeOpen(open => !open) }}
        >
         {validFilterAge ? `${t('agePrefix')}${validFilterAge}` : t('age')}
        </button>
        {validFilterAge && (
         <button
          type="button"
          className="age-clear-chip"
          aria-label={`Clear age ${validFilterAge} filter`}
          onClick={() => setFilters(current => ({ ...current, age: '' }))}
         >
          ×
         </button>
        )}
       </div>
       <div className="reservation-chips" role="group" aria-label="Reservation and women filters">
        <select
         className="reservation-select"
         aria-label={t('reservationLabel')}
         value={filters.reservation}
         onChange={e => setFilters(current => ({ ...current, reservation: e.target.value }))}
        >
         <option value="General">{t('general')}</option>
         <option value="SC">{t('sc')}</option>
         <option value="ST">{t('st')}</option>
         <option value="OBC">{t('obc')}</option>
         <option value="EWS">{t('ews')}</option>
         <option value="Ex-Servicemen">{t('exServicemen')}</option>
        </select>
        <button
         type="button"
         className={`elig-pill${filters.women === 'friendly' ? ' active-age' : ''}`}
         aria-pressed={filters.women === 'friendly'}
         onClick={() => setFilters(current => ({ ...current, women: current.women === 'friendly' ? '' : 'friendly' }))}
        >
         {t('womenFriendly')}
        </button>
        <button
         type="button"
         className={`elig-pill${filters.women === 'only' ? ' active-age' : ''}`}
         aria-pressed={filters.women === 'only'}
         onClick={() => setFilters(current => ({ ...current, women: current.women === 'only' ? '' : 'only' }))}
        >
         {t('womenOnly')}
        </button>
       </div>
      </div>
      {!statePickerNeeded && (
       <label className="qualify-state">
        {t('stateLabel')}{' '}
        <select aria-label="State filter" value={filters.state} onChange={e => setFilters(current => ({ ...current, state: e.target.value }))}>
         <option value="">{t('anyState')}</option>
         {states.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
       </label>
      )}
      {ageOpen && (
       <form
        id="eligibility-age-popover"
        className="age-popover"
        noValidate
        aria-label="Filter notices by your age"
        onSubmit={e => { e.preventDefault(); applyAgeFilter(ageDraft) }}
       >
        <label htmlFor="quick-age-input">{t('yourAge')}</label>
        <div className="age-popover-row">
         <input
          id="quick-age-input"
          ref={ageInputRef}
          type="number"
          min={16}
          max={100}
          inputMode="numeric"
          placeholder="e.g. 24"
          aria-invalid={!!ageError || undefined}
          aria-describedby={ageError ? 'quick-age-error' : undefined}
          value={ageDraft}
          onChange={e => { setAgeDraft(e.target.value); if (ageError) setAgeError('') }}
         />
         <button type="submit" className="primary-button age-apply">{t('apply')}</button>
         {(filters.age || ageDraft) && (
          <button
           type="button"
           className="secondary-button age-clear"
           onClick={() => { setAgeError(''); setAgeDraft(''); setFilters(current => ({ ...current, age: '' })); setAgeOpen(false); ageTriggerRef.current?.focus({ preventScroll: true }) }}
          >
           {t('clear')}
          </button>
         )}
        </div>
        {ageError && <p id="quick-age-error" className="filter-error" role="status">{ageError}</p>}
       </form>
      )}
     </div>

     {/* Row 1: Single-select exam category rail */}
     <div className="category-rail-wrap wrap" ref={moreCategoriesRef}>
      <div className="quick-exams-rail" data-more={canScrollExams ? 'true' : 'false'}>
       <div
        ref={quickExamsRef}
        className="quick-exams"
        role="group"
        aria-label="Exam category filter"
        onScroll={e => {
         const el = e.currentTarget
         setCanScrollExams(el.scrollWidth - el.clientWidth - el.scrollLeft > 4)
        }}
       >
        <button
         type="button"
         aria-pressed={!activeCategory}
         onClick={() => setFilters(current => ({ ...current, category: '', categories: [] }))}
        >
         All
        </button>
        {primaryCategories.map(category => (
         <button
          type="button"
          key={category}
          aria-pressed={activeCategory === category}
          onClick={() => selectCategory(category)}
         >
          {category}
         </button>
        ))}
        <button
         type="button"
         className={moreCategoriesOpen || isSecondaryCategoryActive ? 'more-trigger active' : 'more-trigger'}
         aria-expanded={moreCategoriesOpen}
         aria-controls="more-categories-panel"
         aria-pressed={isSecondaryCategoryActive}
         onClick={() => { setAgeOpen(false); setMoreCategoriesOpen(open => !open) }}
        >
         <span>{isSecondaryCategoryActive ? `More: ${activeCategory}` : 'More'}</span>
         <ChevronDown size={14} aria-hidden="true" />
        </button>
       </div>
       <span className="quick-exams-cue" aria-hidden="true"><ChevronRight size={14} /></span>
      </div>
      {moreCategoriesOpen && (
       <div id="more-categories-panel" className="more-categories-panel" role="group" aria-label="More exam categories">
        {secondaryCategories.map(category => (
         <button
          type="button"
          key={category}
          aria-pressed={activeCategory === category}
          onClick={() => { selectCategory(category); setMoreCategoriesOpen(false) }}
         >
          {category}
         </button>
        ))}
       </div>
      )}
     </div>

     {/* Row 2: Exclusive urgency / status segmented bar */}
     <div className="status-bar-wrap wrap">
      <div className="status-segmented" role="group" aria-label="Deadline and notice status filters">
       <button type="button" aria-pressed={isAllStatusActive} onClick={clearStatusBar}>All</button>
       <button type="button" aria-pressed={filters.urgency === 'today' && !normStatus} onClick={() => selectUrgencyWindow('today')}>
        Expiring Today <span>({urgencyCounts.today})</span>
       </button>
       <button type="button" aria-pressed={filters.urgency === 'week' && !normStatus} onClick={() => selectUrgencyWindow('week')}>
        This Week <span>({urgencyCounts.week})</span>
       </button>
       <button type="button" aria-pressed={!filters.urgency && normStatus === 'admit_card'} onClick={() => selectStatusTab('admit_card')}>
        Admit Card
       </button>
       <button type="button" aria-pressed={!filters.urgency && normStatus === 'result'} onClick={() => selectStatusTab('result')}>
        Result
       </button>
       {!filters.urgency && normStatus && !['admit_card', 'result'].includes(normStatus) && (
        <button
         type="button"
         className="status-other-pill"
         aria-pressed="true"
         aria-label={`Clear ${statusChipLabel(normStatus, filters.status)} status filter`}
         onClick={clearStatusBar}
        >
         {statusChipLabel(normStatus, filters.status)} ×
        </button>
       )}
      </div>
     </div>

     </div>
    )}

   {view === 'state' && !statePickerNeeded && (
    <div className="state-controls wrap">
     <label>
      <input type="checkbox" checked={filters.includeNational} onChange={e => setFilters(current => ({ ...current, includeNational: e.target.checked }))} />
      {' '}{t('includeAllIndia')}
     </label>
     {filters.includeNational && filters.state && (
      <span className="scope-indicator">
       {filters.state} · includes All-India
      </span>
     )}
     {!profile?.homeState && (
      <button type="button" className="text-button" onClick={() => setProfileOpen(true)}>
       {t('setHomeState')}
      </button>
     )}
    </div>
   )}

   {view === 'forYou' && !configuredProfile && (
    <div className="preference-strip wrap">
     <span>{t('forYouHint')}</span>
     <button type="button" onClick={() => setProfileOpen(true)}>{t('setPreferences')}</button>
     <button type="button" className="text-button" onClick={() => switchView('all')}>{t('browseAll')}</button>
    </div>
   )}

  {view === 'roadmaps' ? (
   <div id="roadmap-view" className="roadmap-view">
    <LazyErrorBoundary label="Roadmaps" onRetry={handleLazyRetry}>
     <Suspense fallback={<div className="roadmap-loading wrap" role="status">Loading roadmaps…</div>}>
      <RoadmapHub
       activeJob={roadmapJob}
       onViewNotices={(query, roadmap?: ExamRoadmap) => {
        setView('all')
        const now = Date.now()
        const live = jobs.filter(job => showUnexpired(job, defaultFilters, now))
        const patch = selectRoadmapNoticeFilters(live, query, roadmap, roadmapJob)
        setRoadmapFallback(roadmapCategoryFallback(live, query, roadmap, roadmapJob))
        setFilters({ ...defaultFilters, ...patch })
        scheduleScroll('opportunities')
       }}
      />
     </Suspense>
    </LazyErrorBoundary>
   </div>
  ) : (
    <>
      <section className="listings wrap" id="opportunities">
      {notice && <p className="notice" role="status">{notice}</p>}
      {roadmapFallback && (
       <div className="notice roadmap-fallback-notice" role="status">
        <span>{`No ${roadmapFallback.label} notices found in the current feed. `}</span>
        <button
         type="button"
         className="text-button"
         onClick={() => {
          setFilters(current => applyRoadmapCategoryFallback(current, roadmapFallback))
          setRoadmapFallback(null)
         }}
        >
         Show all {roadmapFallback.category} notices
        </button>
        <button type="button" className="text-button" onClick={() => setRoadmapFallback(null)}>
         Keep exam-specific
        </button>
       </div>
      )}
      {view === 'saved' && error && (
       <div className="notice saved-offline-warning" role="status">
        <span>API unavailable — showing locally saved snapshots, which may be stale.</span>
        <button type="button" className="secondary-button" onClick={() => void loadData(true)}>Retry</button>
       </div>
      )}
      {view === 'forYou' && configuredProfile && forYouStrictCount === 0 && showOtherForYou && (
       <div className="notice foryou-fallback-warning" role="status">
        <span>Showing other notices — none match your saved preferences. Review eligibility before applying.</span>
        <button type="button" className="text-button" onClick={() => setShowOtherForYou(false)}>Hide other notices</button>
       </div>
      )}
      <div className="listing-layout">
       <div className="desktop-filter">
        {!drawer && <FilterSidebar filters={filters} setFilters={updateSidebarFilters} baseline={baseline} clear={clearFilters} hasCenters={hasCenters} hasDeadlines={hasDeadlines} />}
       </div>
       <div className="results">
        <div className="results-heading">
         <div className="results-count">
          <strong aria-live="polite">{resultsLoading ? 'Finding notices' : error && view !== 'saved' ? 'Notices unavailable' : statePickerNeeded ? t('chooseStateScope') : `${filtered.length} ${t(filtered.length === 1 ? 'notice' : 'notices')}${matchScope.length ? `${t('forScope')}${matchScope.join(' · ')}` : ''}`}</strong>
          <span>{filters.level === 'All' ? '' : ` · ${filters.level} level`}</span>
         </div>
         {view !== 'saved' && (
          <div className="mobile-scope-picker" role="group" aria-label="Notice feed scope">
           {([['all', 'All'], ['state', 'My State'], ['forYou', 'For You']] as const).map(([scopeId, label]) => (
            <button
             key={scopeId}
             type="button"
             aria-pressed={view === scopeId}
             className={view === scopeId ? 'active' : ''}
             onClick={() => switchNoticeScope(scopeId)}
            >
             {label}
            </button>
           ))}
          </div>
         )}
         <span className="results-sort">{t('sortedBy')} {view === 'forYou' ? t('match') : filters.sort.toUpperCase()}</span>
        </div>

        {activeFilters.length > 0 && (
         <div className="active-filters">
          {activeFilters.map((x, i) => <button type="button" key={i} onClick={x.remove}>{x.label} ×</button>)}
          <button type="button" onClick={clearFilters}>Clear all</button>
         </div>
        )}

        {statePickerNeeded && (
         <div className="empty-state">
          <MapIcon size={27} />
          <h3>Pick your state to filter notices</h3>
          <p>My State shows notices for your home state. Choose a state below, or save it in your profile so it stays selected.</p>
          <div className="empty-state-actions">
           <label className="inline-state-select">
            State{' '}
            <select aria-label="Filter notices by state" value={filters.state} onChange={e => setFilters(current => ({ ...current, state: e.target.value }))}>
             <option value="">Select state / UT</option>
             {states.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
           </label>
           <button type="button" className="secondary-button" onClick={() => setProfileOpen(true)}>Set home state in Preferences</button>
          </div>
         </div>
        )}

        {resultsLoading ? (
         <div className="jobs-grid">{Array.from({ length: 4 }, (_, i) => <div className="skeleton" key={i}><div /><div /><div /></div>)}</div>
        ) : error && view !== 'saved' ? (
         <div className="empty-state">
          <h3>We couldn’t reach the radar.</h3>
          <p>{error}</p>
          <button type="button" className="secondary-button" onClick={() => void loadData(true)}>Try again</button>
         </div>
        ) : filtered.length ? (
         <LayoutGroup>
          <motion.div layout={!reduced} className="jobs-grid">
           <AnimatePresence mode="popLayout">
            {filtered.slice(0, visibleCount).map((job, i) => {
             const matchEval = view === 'forYou' && configuredProfile && !showOtherForYou ? evaluateProfileMatch(job, profile) : null
             return (
              <motion.div
               layout={!reduced}
               key={job.id}
               initial={reduced ? false : { opacity: 0, y: 12 }}
               animate={{ opacity: 1, y: 0 }}
               exit={reduced ? {} : { opacity: 0, scale: .97 }}
               transition={{ layout: { type: 'spring', stiffness: 320, damping: 28 }, opacity: { duration: .2, delay: reduced ? 0 : Math.min(i * .025, .3) } }}
              >
               <JobCard
                job={job}
                now={nowTick}
                onUrgency={applyCardUrgency}
                matchScore={matchEval?.score ?? undefined}
                matchNote={matchEval?.note}
                matchInsufficient={matchEval?.insufficient}
                eligibilityMatch={view === 'forYou' && configuredProfile && !showOtherForYou && badgeEligibilityMatches(job, profile.qualification, profile.age)}
                bookmarked={bookmarks.some(id => String(id) === String(job.id))}
                onBookmark={() => void bookmark(job)}
                onOpen={() => setSelected(job)}
               />
              </motion.div>
             )
            })}
           </AnimatePresence>
          </motion.div>
          {visibleCount < filtered.length && (
           <button type="button" className="secondary-button show-more-btn" onClick={() => setVisibleCount(count => count + 24)}>
            Show more ({filtered.length - visibleCount} remaining)
           </button>
          )}
         </LayoutGroup>
        ) : (
         <div className="empty-state">
          <Menu size={27} />
          {view === 'forYou' && configuredProfile && forYouStrictCount === 0 ? (
           <>
            <h3>{t('noMatchPreferences')}</h3>
            <p>{t('noMatchPreferencesHint')}</p>
            <div className="empty-state-actions">
             <button type="button" className="secondary-button" onClick={() => setProfileOpen(true)}>{t('editPreferences')}</button>
             {forYouOtherCount > 0 && (
              <button type="button" className="primary-button" onClick={() => setShowOtherForYou(true)}>
               {t('showOther')} ({forYouOtherCount})
              </button>
             )}
            </div>
           </>
          ) : (
           <>
            <h3>{t('noNotices')}</h3>
            {validFilterAge && filtered.length === 0 && view !== 'saved' && (
             <div className="relaxation-note" role="status">
              <p><strong>{t('ageNoMatchTitle')}</strong> {t('ageNoMatchHint')}</p>
              <button type="button" className="secondary-button" onClick={() => setFilters(current => ({ ...current, age: '' }))}>{t('ageNoMatchClear')}</button>
             </div>
            )}
            {view === 'saved' && savedCount === 0 ? (
             <>
              <p>No saved notices yet</p>
              <button type="button" className="secondary-button" onClick={() => switchView('all')}>Browse all notices</button>
             </>
            ) : view !== 'saved' && jobs.length === 0 ? (
             <>
              <p>No listings available yet. Verify extracted links and eligibility at the source.</p>
              <button type="button" className="secondary-button" onClick={() => void sync()} disabled={syncing}>{import.meta.env.VITE_CF_DEPLOY ? 'Refresh listings' : 'Sync portals'}</button>
             </>
            ) : (
             <>
              <p>Try another search or clear your filters to see more.</p>
              <button type="button" className="secondary-button" onClick={clearFilters}>Clear filters</button>
             </>
            )}
           </>
          )}
         </div>
        )}
       </div>
      </div>
     </section>

     {!!meta.trending?.length && (
      <section className="trending-disclosure wrap" aria-label="Trending exams">
       <TrendingTicker
        items={meta.trending}
        onSelect={item => {
         const match = findTrendingJob(jobs, item)
         if (match) { setSelected(match); return }
         setView('all')
         setFilters({ ...defaultFilters, search: item.title })
         scheduleScroll('opportunities')
        }}
       />
      </section>
     )}
    </>
   )}
  </main>

  <footer className="wrap footer">
   <div id="network" className="footer-portal-pill">
    <SyncStatusBar meta={meta} sync={sync} syncing={syncing} syncStatus={syncStatus} />
   </div>
   <div className="kpi-strip">
    {stats.map(([label, value]) => (
     <div className="kpi-card" key={label}>
      <span>{label}</span>
      <strong>{value == null ? '—' : <CountUp value={value} />}</strong>
     </div>
    ))}
   </div>
   <div className="brand"><span className="brand-icon"><Radar size={18} /></span><span>BHARAT <b>EXAM RADAR</b></span></div>
   <span className="footer-disclaimer">Notices are automated leads and not verified — please verify dates, fees, and eligibility at the official source.</span>
   <span>YOUR AMBITION DESERVES DIRECTION.</span>
   <span>MADE FOR INDIA'S ASPIRANTS ✳</span>
  </footer>

  <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
   <button
    type="button"
    className={view === 'all' || view === 'state' || view === 'forYou' ? 'active' : ''}
    aria-current={view === 'all' || view === 'state' || view === 'forYou' ? 'page' : undefined}
    onClick={returnToNoticeFeed}
   >
    <Newspaper size={19} aria-hidden="true" />
    <span>Notices</span>
   </button>
   <button
    type="button"
    className={view === 'saved' ? 'active' : ''}
    aria-current={view === 'saved' ? 'page' : undefined}
    onClick={() => switchView('saved')}
   >
    <Bookmark size={19} aria-hidden="true" />
    <span>Saved{savedCount > 0 ? ` (${savedCount})` : ''}</span>
   </button>
   <button
    type="button"
    className={view === 'roadmaps' ? 'active' : ''}
    aria-current={view === 'roadmaps' ? 'page' : undefined}
    onClick={() => switchView('roadmaps')}
   >
    <Compass size={19} aria-hidden="true" />
    <span>Roadmaps</span>
   </button>
   <button type="button" onClick={onOpenPalette}>
    <Search size={19} aria-hidden="true" />
    <span>Search</span>
   </button>
   <button
    type="button"
    className={drawer || activeFilters.length > 0 ? 'active' : ''}
    aria-expanded={drawer}
    aria-controls="filter-drawer"
    onClick={e => openDrawerFrom(e.currentTarget)}
   >
    <SlidersHorizontal size={19} aria-hidden="true" />
    <span>Filters{activeFilters.length > 0 ? ` (${activeFilters.length})` : ''}</span>
   </button>
  </nav>

  {paletteLoaded && (
   <LazyErrorBoundary label="Search" onRetry={handleLazyRetry}>
    <Suspense fallback={null}>
     <CommandPalette
      open={paletteOpen}
      setOpen={setPaletteOpen}
      jobs={jobs}
      onJob={setSelected}
      onFilter={(patch, saved) => {
       const cat = patch.categories?.[0] || patch.category || ''
       if (saved) {
        if (view !== 'saved') {
         savedReturnFiltersRef.current = {
          view: noticeScopeRef.current,
          filters: { ...filters, hideExpired: filters.hideExpired !== false },
         }
        }
        setView('saved')
        setFilters({ ...defaultFilters, ...patch, category: cat, categories: cat ? [cat] : [], hideExpired: false })
       } else {
        savedReturnFiltersRef.current = null
        setView('all')
        setFilters({ ...defaultFilters, ...patch, category: cat, categories: cat ? [cat] : [], hideExpired: true })
       }
       scheduleScroll('opportunities')
      }}
     />
    </Suspense>
   </LazyErrorBoundary>
  )}

  {selected && (
   <LazyErrorBoundary label="Notice details" onRetry={handleLazyRetry}>
    <Suspense fallback={null}>
     <JobDetailModal
     job={selected}
     now={nowTick}
     onOpenRoadmap={job => {
      setRoadmapJob(job)
      setSelected(null)
      setView('roadmaps')
      scheduleScroll('roadmap-view')
     }}
     syncGeneration={generation}
     currentSyncGeneration={syncGeneration}
     onEnrich={async updated => {
      if (generation !== syncGeneration.current) return
      if (bookmarks.some(id => String(id) === String(updated.id))) {
       try { await api.mergeSavedJobs([updated]) } catch {}
      }
      if (generation !== syncGeneration.current) return
      setJobs(old => uniqueJobs(updateJob(old, updated)))
      setSavedJobs(old => updateJob(old, updated))
      setSelected(old => old && String(old.id) === String(updated.id) ? updated : old)
     }}
     close={() => setSelected(null)}
     bookmarked={bookmarks.some(id => String(id) === String(selected.id))}
     bookmarkError={modalBookmarkError}
     onBookmark={() => void bookmark(selected, true)}
     onRetryBookmark={() => void bookmark(selected, true)}
     previous={filtered.findIndex(j => j.id === selected.id) > 0 ? () => setSelected(filtered[filtered.findIndex(j => j.id) - 1]) : undefined}
     next={filtered.findIndex(j => j.id === selected.id) >= 0 && filtered.findIndex(j => j.id === selected.id) < filtered.length - 1 ? () => setSelected(filtered[filtered.findIndex(j => j.id) + 1]) : undefined}
    />
   </Suspense>
   </LazyErrorBoundary>
  )}

  {profileOpen && (
   <LazyErrorBoundary label="Preferences" onRetry={handleLazyRetry}>
    <Suspense fallback={null}>
     <ProfileModal
     profile={profile || emptyProfile}
     close={() => setProfileOpen(false)}
     save={async p => {
      await api.saveProfile(p)
      profileMutationGeneration.current++
      setProfile(p)
      if (view === 'state') setFilters(current => ({ ...current, state: p.homeState || current.state || '' }))
     }}
    />
   </Suspense>
   </LazyErrorBoundary>
  )}

  <dialog
   id="filter-drawer"
   ref={drawerRef}
   className="drawer"
   aria-label="Filters"
   onCancel={event => {
    event.preventDefault()
    setDrawer(false)
   }}
   onClick={event => {
    if (event.target !== event.currentTarget) return
    const { top } = event.currentTarget.getBoundingClientRect()
    if (event.clientY < top) setDrawer(false)
   }}
   onKeyDown={event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
     event.preventDefault()
     event.stopPropagation()
    }
   }}
  >
   {drawer && (
    <>
     <div className="drawer-top">
      <div className="drawer-scope" role="group" aria-label="Feed view">
       <MapIcon size={15} aria-hidden="true" />
       {([['all', 'All'], ['state', 'My State'], ['forYou', 'For You']] as const).map(([scopeId, label]) => (
        <button key={scopeId} type="button" aria-pressed={view === scopeId} className={view === scopeId ? 'active' : ''} onClick={() => switchNoticeScope(scopeId)}>
         {label}
        </button>
       ))}
      </div>
      <button type="button" className="drawer-close" onClick={() => setDrawer(false)}><X size={18} aria-hidden="true" /> Close</button>
     </div>
     <FilterSidebar
      filters={filters}
      setFilters={updateSidebarFilters}
      baseline={baseline}
      clear={clearFilters}
      hasCenters={hasCenters}
      hasDeadlines={hasDeadlines}
      onAgeInvalidChange={setDrawerAgeInvalid}
     />
     {drawerAgeInvalid && <p className="filter-error drawer-apply-error" role="status">Fix or clear the invalid age above before applying filters.</p>}
     <button
      type="button"
      className="primary-button drawer-done"
      disabled={drawerAgeInvalid}
      onClick={() => setDrawer(false)}
     >
      Show {filtered.length} {t(filtered.length === 1 ? 'notice' : 'notices')}
     </button>
    </>
   )}
  </dialog>
 </>
}

export default function App() {
 const [lang, setLang] = useState<Lang>('en')
 useEffect(() => { document.documentElement.lang = lang === 'hi' ? 'hi' : 'en' }, [lang])
 const value = useMemo<I18nValue>(() => ({ lang, setLang, t: (key, params) => translate(key, lang, params) }), [lang])
 return <I18nContext.Provider value={value}><AppInner /></I18nContext.Provider>
}
