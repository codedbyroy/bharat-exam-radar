import { CommandPalette } from './components/CommandPalette'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Menu, Radar, SlidersHorizontal, UserRound, X } from 'lucide-react'
import { api, pickFresherJob } from './api'
import { categories, defaultFilters, emptyProfile, states, type Filters, type Job, type Meta, type Profile, type TrendingItem } from './types'
import RoadmapHub from './components/RoadmapHub'
import { FilterSidebar, getActiveFilters, type NoticeFilters } from './components/FilterSidebar'
import { JobCard, translate, validCalendarDay, type Language } from './components/JobCard'
import { JobDetailModal } from './components/JobDetailModal'
import { ProfileModal } from './components/ProfileModal'
import { SyncStatusBar } from './components/SyncStatusBar'
import { TrendingTicker } from './components/TrendingTicker'
import { GridBackground } from './components/reactbits/GridBackground'
const dayMs = 86_400_000
const istOffset = 330 * 60_000
const languageKey = 'bharat-exam-radar:language'

function readLanguage(): Language {
 try {
  const saved = localStorage.getItem(languageKey)
  if (saved === 'en' || saved === 'hi') return saved
 } catch { /* Storage may be unavailable. */ }
 return navigator.language.toLowerCase().split('-')[0] === 'hi' ? 'hi' : 'en'
}

export function normalizeAgeParam(value: unknown): string {
 const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : ''
 const age = Number(text)
 return /^\d+$/.test(text) && age >= 16 && age <= 100 ? String(age) : ''
}

export function readFilters(): NoticeFilters { const q=new URLSearchParams(window.location.search); const level=q.get('level'); const urgency=q.get('urgency'); return { ...defaultFilters, ...(urgency === 'today' || urgency === 'week' ? { urgency } : {}), search:q.get('search')||'', level:level==='National'||level==='State'?level:'All', state:q.get('state')||'', category:'', categories:q.getAll('category').filter(category => categories.includes(category)).slice(0, 1), includeNational:q.get('includeNational')!=='false', centers:q.getAll('center'), qualification:q.get('qualification')||'', age:normalizeAgeParam(q.get('age')), status:urgency === 'today' || urgency === 'week' ? '' : (q.get('status') || ''), sort:['Most Vacancies','Closing Soonest'].includes(q.get('sort')||'')?q.get('sort')!:'Latest', bookmarked:q.get('bookmarked')==='true', hideExpired:q.get('hideExpired')!=='false' } }
export function fuzzySearchMatch(job: Job, search: string): boolean {
 const term = search.trim().toLowerCase()
 if (!term) return true
 const fields = [job.title, job.organization, job.category, job.state].filter((value): value is string => !!value).map(value => value.toLowerCase())
 if (fields.some(value => value.includes(term))) return true
 const words = fields.flatMap(value => value.split(/[^\p{L}\p{N}]+/u)).filter(Boolean)
 return term.split(/\s+/).every(query => words.some(word => {
  if (word.startsWith(query)) return true
  const limit = query.length >= 8 ? 2 : query.length >= 4 ? 1 : 0
  if (!limit) return false
  let previous = Array.from({ length: word.length + 1 }, (_, index) => index)
  for (let i = 1; i <= query.length; i++) {
   const current = [i]
   for (let j = 1; j <= word.length; j++) current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + Number(query[i - 1] !== word[j - 1]))
   previous = current
  }
  return previous.slice(Math.max(1, query.length - limit), query.length + limit + 1).some(distance => distance <= limit)
 }))
}
export function matchesCenter(center: string, value: string): boolean { const normalized=value.trim().toLowerCase(); return center.toLowerCase()==='delhi ncr'?['delhi','delhi ncr'].includes(normalized):normalized===center.toLowerCase() }
export function deadline(value?: string): number { const day = validCalendarDay(value); return Number.isFinite(day) ? day + dayMs - istOffset - 1 : Infinity }
export function eligibilityMatches(job: Job, qualification: string, age: number | ''): boolean {
 return (!qualification || (!job.qualification?.length || job.qualification.includes(qualification))) &&
   (age === '' || ((!job.minAge || age >= job.minAge) && (!job.maxAge || age <= job.maxAge)))
}
function reservationAgeRelaxation(reservation?: string): number {
 const key = (reservation || '').trim().toLowerCase().replace(/[^a-z]/g, '')
 if (['obc', 'otherbackwardclass', 'otherbackwardclasses'].includes(key)) return 3
 if (['sc', 'scheduledcaste', 'st', 'scheduledtribe', 'scst'].includes(key)) return 5
 if (['pwd', 'pwbd', 'ph', 'personwithdisability', 'personswithdisabilities', 'physicallyhandicapped'].includes(key)) return 10
 return 0
}
export function explicitEligibilityMatches(job: Job, qualification: string, age: number | '', reservation?: string): boolean {
 const maxAge = job.maxAge ? job.maxAge + reservationAgeRelaxation(reservation) : 0
 return (!qualification || !!job.qualification?.includes(qualification)) &&
   (age === '' || (!!job.minAge && !!job.maxAge && age >= job.minAge && age <= maxAge))
}
export function badgeEligibilityMatches(job: Job, qualification: string, age: number | ''): boolean {
 return !!job.qualification?.length && !!qualification && job.qualification.includes(qualification) &&
   !!job.minAge && !!job.maxAge && age !== '' && age >= job.minAge && age <= job.maxAge
}
export function normalizeStatus(status: string): string { return status.trim().toLowerCase().replace(/[\s-]+/g, '_') }
export function istToday(now = Date.now()): string {
 try {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now))
  const part = (type: string) => parts.find(value => value.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
 } catch { return new Date(now + 330 * 60000).toISOString().slice(0,10) }
}
export { validCalendarDay }
export function istWeekRange(now = Date.now()) {
 const day = validCalendarDay(istToday(now))
 const monday = day - ((new Date(day).getUTCDay() + 6) % 7) * 86400000
 return { start: monday, end: monday + 6 * 86400000 }
}
export function isConfirmedUrgency(job: Job, urgency: 'today' | 'week', now = Date.now()): boolean {
 const today = validCalendarDay(istToday(now))
 const due = validCalendarDay(job.lastDate)
 return due >= today && due <= (urgency === 'week' ? istWeekRange(now).end : today) &&
  statusMatches(job, 'closing_soon', now)
}
function normalizeProfile(value: unknown): Profile | null {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return null
 const profile = value as Partial<Profile>
 const clean = (item: unknown) => typeof item === 'string' ? item.trim() : ''
 const list = (items: unknown) => Array.isArray(items) ? [...new Set(items.map(clean).filter(Boolean))] : []
 const age = normalizeAgeParam(profile.age)
 return {
  homeState: clean(profile.homeState), qualification: clean(profile.qualification),
  preferredCenters: list(profile.preferredCenters), targetExams: list(profile.targetExams),
  age: age ? Number(age) : '',
 }
}
export function hasConfiguredPreferences(profile: Profile | null): profile is Profile {
 const normalized = normalizeProfile(profile)
 return !!normalized && !!(normalized.homeState || normalized.qualification ||
  normalized.age !== '' || normalized.preferredCenters.length || normalized.targetExams.length)
}
function applicationStarted(job: Job, today: number): boolean {
 const start = validCalendarDay(job.startDate)
 return Number.isFinite(start) ? start <= today : !job.startDate?.trim() && normalizeStatus(job.status || '') !== 'upcoming'
}
export function statusMatches(job: Job, status: string, now = Date.now()): boolean {
 const target = normalizeStatus(status)
 if (!target) return true
 if (target === 'openings') return ['active', 'closing_soon', 'upcoming', 'unverified'].includes(normalizeStatus(job.status || ''))
 if (target === 'closing_soon') {
  const stored = normalizeStatus(job.status || '')
  const today = validCalendarDay(istToday(now))
  if (!applicationStarted(job, today)) return false
  const due = validCalendarDay(job.lastDate)
  if (!Number.isFinite(due)) return !job.lastDate?.trim() && stored === 'closing_soon'
  return !['closed', 'expired', 'result', 'admit_card', 'answer_key', 'syllabus'].includes(stored) && due >= today && due <= today + 7 * 86400000
 }
 if (target === 'active') return ['active', 'open'].includes(normalizeStatus(job.status || ''))
 return normalizeStatus(job.status || '') === target
}
export function isExpired(job: Job, now = Date.now()): boolean { return deadline(job.lastDate) < now }
export function showUnexpired(job: Job, filters: Filters, now = Date.now()): boolean { return !filters.hideExpired || ['result','admit_card','answer_key','syllabus'].includes(normalizeStatus(job.status || '')) || (!['closed','expired'].includes(normalizeStatus(job.status || '')) && !isExpired(job, now)) }
export function activeJobCount(jobs: Job[], now = Date.now()): number {
 const today = validCalendarDay(istToday(now))
 return jobs.filter(job => ['active', 'open', 'closing_soon', 'upcoming'].includes(normalizeStatus(job.status || '')) &&
  applicationStarted(job, today) && !isExpired(job, now)).length
}
export function findTrendingJob(jobs: Job[], item: TrendingItem): Job | undefined { const normalize = (url?: string) => { try { const parsed = new URL(url || ''); if (!['http:', 'https:'].includes(parsed.protocol)) return ''; parsed.hash = ''; parsed.hostname = parsed.hostname.toLowerCase(); if (parsed.pathname !== '/') parsed.pathname = parsed.pathname.replace(/\/+$/, ''); return parsed.href } catch { return '' } }; const url = normalize(item.url); return url ? jobs.find(job => normalize(job.sourceUrl) === url) : undefined }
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
export function uniqueJobs(jobs: Job[]): Job[] { const seen = new Set<string>(); return jobs.filter(job => { const id = String(job.id); if (seen.has(id)) return false; seen.add(id); return true }) }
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
export function updateJob(jobs: Job[], updated: Job): Job[] { return jobs.map(job => String(job.id) === String(updated.id) ? updated : job) }
export function matchesProfile(job: Job, profile: Profile | null): boolean {
 profile = normalizeProfile(profile)
 if (!profile) return false
 return eligibilityMatches(job, profile.qualification, profile.age) &&
   (!profile.homeState || job.state === profile.homeState || job.state === 'All India' || job.level === 'National') &&
   (!profile.targetExams.length || profile.targetExams.includes(job.category))
}
export function computeMatchScore(job: Job, profile: Profile | null): number | null {
 return matchEvidence(job, normalizeProfile(profile)).score
}

function matchEvidence(job: Job, profile: Profile | null) {
 if (!profile) return { score: null, comparable: 0 }
 let matched = 0
 let comparable = 0
 const compare = (weight: number, available: boolean, matches: boolean) => {
  if (!available) return
  comparable += weight
  if (matches) matched += weight
 }
 const { age, homeState, preferredCenters, qualification, targetExams } = profile
 compare(30, !!targetExams.length && !!job.category?.trim(), targetExams.includes(job.category))
 const national = job.level === 'National' || job.state === 'All India'
 compare(25, !!homeState && (national || !!job.state?.trim()), national || job.state === homeState)
 compare(20, !!preferredCenters.length && !!job.examCenters?.some(center => center.trim()),
  !!job.examCenters?.some(center => preferredCenters.some(preferred => matchesCenter(preferred, center))))
 const min = job.minAge ?? 0
 const max = job.maxAge ?? 0
 compare(15, age !== '' && min > 0 && max >= min, age !== '' && age >= min && age <= max)
 compare(10, !!qualification && !!job.qualification?.some(value => value.trim()), !!job.qualification?.includes(qualification))
 return { score: comparable ? Math.round(matched / comparable * 100) : null, comparable }
}
export function rankForYou(jobs: Job[], profile: Profile | null, requireMatch = false): Job[] {
 const strict = jobs.filter(job => matchesProfile(job, profile))
 const normalized = normalizeProfile(profile)
 return (strict.length || requireMatch ? strict : jobs)
  .map(job => ({ job, ...matchEvidence(job, normalized) }))
  .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.comparable - a.comparable)
  .map(({ job }) => job)
}
const quickStates = [
 ['Bihar', 'बिहार'], ['Uttar Pradesh', 'उत्तर प्रदेश'], ['Delhi', 'दिल्ली'],
 ['Rajasthan', 'राजस्थान'], ['Maharashtra', 'महाराष्ट्र'],
] as const

const hindiMessages: Readonly<Partial<Record<string, string>>> = {
 'Saved snapshots could not be refreshed.': 'सहेजी गई सूचनाओं की प्रतियाँ अपडेट नहीं हो सकीं।',
 'Could not load server bookmarks. Showing locally saved notices.': 'सर्वर से बुकमार्क लोड नहीं हो सके। इस डिवाइस पर सहेजी गई सूचनाएँ दिखाई जा रही हैं।',
 'Could not load opportunities. Check that the API is running, then refresh.': 'अवसरों की सूची लोड नहीं हो सकी। जाँचें कि API चल रहा है, फिर पेज रीफ़्रेश करें।',
 'Could not update bookmark. Please try again.': 'बुकमार्क अपडेट नहीं हो सका। फिर से कोशिश करें।',
 'Sync complete': 'सिंक पूरा हुआ',
 'Sync partially failed': 'सिंक आंशिक रूप से विफल रहा',
 'Sync failed': 'सिंक विफल रहा',
 'Sync succeeded.': 'सिंक सफल रहा।',
 'Sync succeeded, but saved snapshots could not be refreshed.': 'सिंक सफल रहा, लेकिन सहेजी गई सूचनाओं की प्रतियाँ अपडेट नहीं हो सकीं।',
 'Sync partially failed. Saved snapshots could not be refreshed.': 'सिंक आंशिक रूप से विफल रहा। सहेजी गई सूचनाओं की प्रतियाँ अपडेट नहीं हो सकीं।',
 'Sync partially failed. Retained listings may be stale.': 'सिंक आंशिक रूप से विफल रहा। दिखाई जा रही सूचनाएँ पुरानी हो सकती हैं।',
 'Sync failed. Saved snapshots could not be refreshed.': 'सिंक विफल रहा। सहेजी गई सूचनाओं की प्रतियाँ अपडेट नहीं हो सकीं।',
 'Sync failed. Retained listings may be stale.': 'सिंक विफल रहा। दिखाई जा रही सूचनाएँ पुरानी हो सकती हैं।',
 'Could not sync portals. Please try again.': 'पोर्टल सिंक नहीं हो सके। फिर से कोशिश करें।',
}

const hindiFilterLabels: Readonly<Partial<Record<string, string>>> = {
 'Exclude All-India exams': 'अखिल भारतीय परीक्षाएँ शामिल न करें',
 'Bookmarked only': 'केवल सहेजी गई सूचनाएँ',
 'Hide expired openings': 'बंद भर्तियाँ छिपाएँ',
 'Include expired openings': 'बंद भर्तियाँ शामिल करें',
 'level: National': 'स्तर: राष्ट्रीय',
 'level: State': 'स्तर: राज्य',
 'level: All': 'स्तर: सभी',
 'sort: Latest': 'क्रम: नवीनतम',
 'sort: Most Vacancies': 'क्रम: सबसे अधिक रिक्त पद',
 'sort: Closing Soonest': 'क्रम: निकटतम अंतिम तिथि',
 state: 'राज्य', qualification: 'योग्यता', age: 'आयु', status: 'स्थिति', search: 'खोज',
}

function filterLabel(label: string, lang: Language): string {
 if (lang === 'en') return label
 const prefix = label.split(': ', 1)[0]
 return hindiFilterLabels[label] ?? (hindiFilterLabels[prefix] ? hindiFilterLabels[prefix] + label.slice(prefix.length) : label)
}

/** Human-readable label for the inline scope indicator (active state + national reach). */
export function activeScopeLabel(view: string, filters: Filters, stateBaseline: string, lang: Language = 'en'): string {
 const T = translate(lang)
 const state = view === 'state' ? stateBaseline : filters.state
 const hindiState = quickStates.find(([name]) => name === state)?.[1] ?? state
 const stateOnly = T(`${state} only`, `केवल ${hindiState}`)
 if (filters.level === 'National') return T('National only', 'केवल राष्ट्रीय')
 if (filters.level === 'State') return state ? stateOnly : T('State only', 'केवल राज्य')
 if (!state) return T('All India', 'अखिल भारत')
 return filters.includeNational ? T(`${state} + All-India`, `${hindiState} + अखिल भारत`) : stateOnly
}
export default function App() { const [filters,setFilters]=useState(readFilters); const [jobs,setJobs]=useState<Job[]>([]); const [savedJobs,setSavedJobs]=useState<Job[]>([]); const [savedJobsLoaded,setSavedJobsLoaded]=useState(false); const [meta,setMeta]=useState<Meta>({}); const [bookmarks,setBookmarks]=useState<(string|number)[]>([]); const [profile,setProfile]=useState<Profile|null>(null); const [loading,setLoading]=useState(true); const [error,setError]=useState(''); const [notice,setNotice]=useState(''); const [selected,setSelected]=useState<Job|null>(null); const [roadmapJob,setRoadmapJob]=useState<Job|null>(null); const [profileOpen,setProfileOpen]=useState(false); const [drawer,setDrawer]=useState(false); const [paletteOpen,setPaletteOpen]=useState(false); const [syncing,setSyncing]=useState(false); const [view,setView]=useState<'all'|'state'|'forYou'|'saved'|'roadmaps'>('all'); const [quickState,setQuickState]=useState('Bihar'); const [visibleCount,setVisibleCount]=useState(24); const reduced=useReducedMotion();
 const [profileReady, setProfileReady] = useState(false)
 const profileMutationGeneration=useRef(0); const pendingBookmarks=useRef(new Set<string>()); const bookmarkMutations=useRef<BookmarkMutation[]>([]); const bookmarkSequence=useRef(0); const syncGeneration=useRef(0); const syncCommitted=useRef(0); const bookmarksSyncCommitted=useRef(0); const [generation,setGeneration]=useState(0);
 const [todayKey,setTodayKey]=useState(()=>istToday());
 const [lang, setLang] = useState(readLanguage)
 const toggleLanguage = () => {
  const next = lang === 'hi' ? 'en' : 'hi'
  setLang(next)
  try { localStorage.setItem(languageKey, next) } catch { /* Keep the choice for this session. */ }
 }
 const T = translate(lang)
 useEffect(() => { document.documentElement.lang = lang }, [lang])
 const configuredProfile = hasConfiguredPreferences(profile) ? profile : null
 const [syncStatus, setSyncStatus] = useState('')
 const [scrollRequest, setScrollRequest] = useState<{ id: 'opportunities' | 'roadmap-view' } | null>(null)
 const scheduleScroll = (id: 'opportunities' | 'roadmap-view' = 'opportunities') => setScrollRequest({ id })
 useEffect(() => {
  if (!scrollRequest) return
  document.getElementById(scrollRequest.id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  setScrollRequest(null)
 }, [scrollRequest, reduced])
 const storageGeneration=useRef(0);
 const drawerRef = useRef<HTMLDialogElement>(null)
 const filterTriggerRef = useRef<HTMLButtonElement>(null)
 const drawerCloseRef = useRef<HTMLButtonElement>(null)
 const drawerDoneRef = useRef<HTMLButtonElement>(null)
 const backdropPress = useRef(false)
 useEffect(() => {
  if (!drawer || !drawerRef.current) return
  const dialog = drawerRef.current
  const trigger = filterTriggerRef.current
  const previousOverflow = document.body.style.overflow
  dialog.showModal()
  document.body.style.overflow = 'hidden'
  drawerCloseRef.current?.focus()
  return () => {
   dialog.close()
   document.body.style.overflow = previousOverflow
   trigger?.focus({ preventScroll: true })
  }
 }, [drawer])

 useEffect(()=>{let active=true; const onStorage=(event:StorageEvent)=>{if(event.key!==null && !event.key.startsWith('bharat-exam-radar:bookmarks'))return; const storageVersion=++storageGeneration.current; const start=++bookmarkSequence.current; bookmarksSyncCommitted.current++; setBookmarks(api.localBookmarks()); void api.savedJobs().then(snapshots=>{if(active && storageVersion===storageGeneration.current) setSavedJobs(old=>reconcileSavedJobs(snapshots,old,bookmarkMutations.current.slice(),start))}).catch(()=>{})}; window.addEventListener('storage',onStorage); return ()=>{active=false;window.removeEventListener('storage',onStorage)}},[]);
 useEffect(()=>{ const now=Date.now(); const midnight=Date.parse(istToday(now)+'T00:00:00Z') + 86400000 - 330*60000; const timeout=setTimeout(()=>setTodayKey(istToday()),Math.max(1,midnight-now)); return ()=>clearTimeout(timeout) },[todayKey]);
 useEffect(() => {
  let active = true
  const profileLoadGeneration = profileMutationGeneration.current
  const loadProfile = async () => {
   try {
    const loadedProfile = await api.profile()
    if (active && profileLoadGeneration === profileMutationGeneration.current) setProfile(normalizeProfile(loadedProfile))
   } catch {
    // My State falls back to the quick state when the profile cannot load.
   } finally {
    if (active) setProfileReady(true)
   }
  }
  void loadProfile()
  return () => { active = false }
 }, [])
 useEffect(()=>{ const load=async()=>{const loadGeneration=syncCommitted.current; const bookmarksLoadGeneration=bookmarksSyncCommitted.current; const storageLoadGeneration=storageGeneration.current; const bookmarkStart=bookmarkSequence.current;
  const loadSnapshots=async()=>{try { const snapshots=await api.savedJobs(); if(isCurrentLoad(loadGeneration,syncCommitted.current) && storageLoadGeneration===storageGeneration.current) setSavedJobs(old=>reconcileSavedJobs(snapshots,old,bookmarkMutations.current.slice(),bookmarkStart)) } catch { if(isCurrentLoad(loadGeneration,syncCommitted.current)) setNotice('Saved snapshots could not be refreshed.') } finally { setSavedJobsLoaded(true) }};
  setBookmarks(reconcileBookmarks(api.localBookmarks(),bookmarkMutations.current,bookmarkStart)); void loadSnapshots();
  const jobsPromise=api.jobs(); const bookmarksPromise=api.bookmarks();
  void bookmarksPromise.then(b=>{if(isCurrentLoad(bookmarksLoadGeneration,bookmarksSyncCommitted.current)) setBookmarks(reconcileBookmarks(Array.isArray(b)?b:b.bookmarks,bookmarkMutations.current,bookmarkStart))}).catch(()=>{if(isCurrentLoad(bookmarksLoadGeneration,bookmarksSyncCommitted.current)) setNotice('Could not load server bookmarks. Showing locally saved notices.')});
  void Promise.allSettled([jobsPromise,bookmarksPromise]).then(async ([j])=>{ if(j.status==='fulfilled' && isCurrentLoad(loadGeneration,syncCommitted.current)) try { await api.mergeSavedJobs(j.value); await loadSnapshots() } catch { if(isCurrentLoad(loadGeneration,syncCommitted.current)) setNotice('Saved snapshots could not be refreshed.') } });
  void api.meta().then(loadedMeta => {
   if (isCurrentLoad(loadGeneration, syncCommitted.current)) setMeta(loadedMeta)
  }).catch(() => { /* Listings can render without metadata. */ })
  try {
   const listings = await jobsPromise
   if (isCurrentLoad(loadGeneration, syncCommitted.current)) setJobs(uniqueJobs(listings))
  } catch {
   if (isCurrentLoad(loadGeneration, syncCommitted.current)) setError('Could not load opportunities. Check that the API is running, then refresh.')
  } finally {
   setLoading(false)
  }
 }; void load() },[])
 const selectedCategory = filters.categories[0] || ''
 useEffect(()=>{const q=new URLSearchParams(); if(filters.urgency)q.set('urgency',filters.urgency); if(filters.search)q.set('search',filters.search); if(filters.level!=='All')q.set('level',filters.level); if(filters.state)q.set('state',filters.state); if(selectedCategory)q.set('category',selectedCategory); if(!filters.includeNational)q.set('includeNational','false'); filters.centers.forEach(center=>q.append('center',center)); if(filters.qualification)q.set('qualification',filters.qualification); const age = normalizeAgeParam(filters.age); if(age)q.set('age',age); if(filters.status && !filters.urgency)q.set('status',normalizeStatus(filters.status)); if(filters.sort!=='Latest')q.set('sort',filters.sort); if(filters.bookmarked)q.set('bookmarked','true'); if(!filters.hideExpired)q.set('hideExpired','false'); const query=q.toString(); window.history.replaceState(null,'',`${window.location.pathname}${query?'?'+query:''}${window.location.hash}`) },[filters, selectedCategory]);
 useEffect(()=>{const onPop=()=>setFilters(readFilters()); window.addEventListener('popstate',onPop); return ()=>window.removeEventListener('popstate',onPop)},[])
 useEffect(()=>{if(!selected&&!profileOpen)return; const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){setSelected(null);setProfileOpen(false)}}; window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[selected,profileOpen]);
 const today = validCalendarDay(todayKey) - istOffset; const urgencyDeadline = (value?: string) => { const date = deadline(value); return date >= today ? date : Infinity };
 const hasCenters=!!meta.examCenters?.length||jobs.some(j=>!!j.examCenters?.length); const hasDeadlines=jobs.some(j=>Number.isFinite(urgencyDeadline(j.lastDate)));
 const filtered=useMemo(()=>{const term=filters.search.trim().toLowerCase(); const now=Date.now(); const candidates=jobsForView(jobs,savedJobs,view==='saved'||filters.bookmarked).filter(j=>{return showUnexpired(j,filters,now) && fuzzySearchMatch(j,term) && (filters.level==='All'||j.level===filters.level) && (!filters.state||j.state===filters.state||(filters.includeNational&&j.level==='National')) && (!selectedCategory||selectedCategory===j.category) && (view!=='saved'||bookmarks.some(id=>String(id)===String(j.id))) && (!filters.centers.length||filters.centers.some(center=>j.examCenters?.some(value=>matchesCenter(center,value)))) && explicitEligibilityMatches(j,filters.qualification,normalizeAgeParam(filters.age) ? Number(filters.age) : '',filters.reservation) && statusMatches(j,filters.status,now) && (!filters.bookmarked||bookmarks.some(id=>String(id)===String(j.id))) });
  const { urgency } = filters;
  const matching = urgency ? candidates.filter(job => isConfirmedUrgency(job, urgency, now)) : candidates;
  const filtered = view === 'forYou' ? rankForYou(matching, configuredProfile, !!configuredProfile) : matching.sort((a,b)=>!filters.status && filters.sort==='Latest' ? (Number(['result','admit_card','answer_key','syllabus'].includes(normalizeStatus(a.status || ''))) - Number(['result','admit_card','answer_key','syllabus'].includes(normalizeStatus(b.status || '')))) || ((b.publishedAt?Date.parse(b.publishedAt):0)-(a.publishedAt?Date.parse(a.publishedAt):0)) : filters.sort==='Closing Soonest'?(urgencyDeadline(a.lastDate)-urgencyDeadline(b.lastDate)):filters.sort==='Most Vacancies'?(b.vacancies||0)-(a.vacancies||0):(b.publishedAt?Date.parse(b.publishedAt):0)-(a.publishedAt?Date.parse(a.publishedAt):0));
  return filtered;
 },[jobs,savedJobs,filters,bookmarks,view,configuredProfile,today,selectedCategory]);
 useEffect(()=>setVisibleCount(24),[filters,view,quickState,profile]);
 const stateBaseline = profile?.homeState || quickState || 'Bihar'
 useEffect(() => {
  if (view === 'state') setFilters(current => current.state === stateBaseline ? current : { ...current, state: stateBaseline })
 }, [view, profile, stateBaseline])
 const baseline = view === 'state' ? { ...defaultFilters, state: stateBaseline }
  : view === 'saved' ? { ...defaultFilters, hideExpired: false } : defaultFilters
 const clearFilters = () => setFilters(baseline)
 const selectState = (state: string) => {
  if (view === 'state') {
   if (!state || (profile?.homeState && state !== profile.homeState)) setView('all')
   else if (!profile?.homeState) setQuickState(state)
  }
  setFilters(current => ({
   ...current,
   state,
   includeNational: state ? current.includeNational : defaultFilters.includeNational,
   level: state && current.level === 'National' ? 'All' : current.level,
  }))
 }
 const selectSector = (category: string) => {
  setFilters(current => ({ ...current, category: '', categories: category ? [category] : [] }))
 }
 const updateSidebarFilters = (next: NoticeFilters) => {
  if (view === 'state' && !next.state) setView('all')
  setFilters({
   ...next,
   includeNational: next.state ? next.includeNational : defaultFilters.includeNational,
   categories: next.categories.slice(-1),
   urgency: next.status ? undefined : next.urgency,
  })
 }
 const activeFilters = getActiveFilters({ ...filters, urgency: undefined }, next => updateSidebarFilters({ ...next, urgency: filters.urgency }), baseline)
 if (filters.urgency) activeFilters.unshift({
  label: filters.urgency === 'week' ? T('This Week', 'इस सप्ताह') : T('Expiring Today', 'आज बंद होने वाले आवेदन'),
  remove: () => setFilters(current => ({ ...current, urgency: undefined })),
 })
 const resultsLoading = loading && !(view === 'saved' && savedJobsLoaded)
 const scopes = [['all', T('All Notices', 'सभी सूचनाएँ')], ['state', T('My State', 'मेरा राज्य')], ['saved', T('Saved', 'सहेजी गई')]] as const
 const scopeLabel = activeScopeLabel(view, filters, stateBaseline, lang)
 const noticeCount = T(`${filtered.length} matching notice${filtered.length === 1 ? '' : 's'}`, `${filtered.length} मेल खाती ${filtered.length === 1 ? 'सूचना' : 'सूचनाएँ'}`)
 const status = normalizeStatus(filters.status)
 const eligibilitySelected = view === 'forYou'
 const quickFilters = [
  ['', T('All', 'सभी')], ['week', T('Closing This Week', 'इस सप्ताह बंद होने वाले आवेदन')],
  ['eligible', T('Eligible for Me', 'मेरे लिए पात्र अवसर')], ['admit_card', T('Admit Card', 'प्रवेश पत्र')], ['result', T('Result', 'परिणाम')],
 ] as const
 const selectQuickFilter = (id: typeof quickFilters[number][0]) => {
  if (id === 'eligible') {
   setView('forYou')
   if (!configuredProfile) setProfileOpen(true)
  } else if (eligibilitySelected) {
   setView('all')
  }
  setFilters(current => ({
   ...current,
   urgency: id === 'week' ? 'week' : undefined,
   status: id === 'admit_card' || id === 'result' ? id : '',
   hideExpired: id === 'eligible' && view === 'saved' ? defaultFilters.hideExpired : current.hideExpired,
  }))
 }
 const applyUrgency = (urgency: 'today' | 'week') => {
  setFilters(current => ({ ...current, urgency, status: '' }))
  scheduleScroll()
 }
 const savedCount = jobsForView(jobs, savedJobs, true).filter(job => bookmarks.some(id => String(id) === String(job.id))).length
 const switchView = (id: typeof view) => {
  if (id === 'state' && !profileReady) return
  setView(id)
  setFilters(id === 'state' ? { ...defaultFilters, state: stateBaseline } : { ...defaultFilters, hideExpired: id !== 'saved' })
  scheduleScroll(id === 'roadmaps' ? 'roadmap-view' : 'opportunities')
 }
 const bookmark=async(job:Job)=>{const id=String(job.id); if(pendingBookmarks.current.has(id))return; pendingBookmarks.current.add(id); const saved=bookmarks.some(id=>String(id)===String(job.id)); try {if(saved)await api.removeBookmark(job.id); else await api.saveBookmark(job.id,job); const mutation={id:job.id,saved:!saved,sequence:++bookmarkSequence.current}; bookmarkMutations.current.push(mutation); setBookmarks(old=>reconcileBookmarks(old,[mutation],0));setSavedJobs(old=>saved?old.filter(item=>String(item.id)!==String(job.id)):uniqueJobs([job,...old]));setNotice('')}catch{setNotice('Could not update bookmark. Please try again.')}finally{pendingBookmarks.current.delete(id)}};
 const sync=async()=>{const storageStart=storageGeneration.current;const syncStartedAt=Date.now();const bookmarkStart=bookmarkSequence.current;const syncId=++syncGeneration.current;let committed=false;setGeneration(syncGeneration.current);setSyncing(true);setSyncStatus('');setNotice('');try{const result=await api.sync();if(syncId!==syncGeneration.current)return;const [jobsResult,metaResult,bookmarksResult]=await Promise.allSettled([api.jobs(),api.meta(),api.bookmarks()]);if(syncId!==syncGeneration.current)return;if(jobsResult.status==='rejected')throw jobsResult.reason;if(metaResult.status==='rejected')throw metaResult.reason;let j=jobsResult.value;const m=metaResult.value;let snapshots:Job[]|null=null;try{j=await api.mergeSavedJobs(j);snapshots=await api.savedJobs()}catch{}if(syncId!==syncGeneration.current)return;syncGeneration.current++;setGeneration(syncGeneration.current);syncCommitted.current++;committed=true;const mutations=bookmarkMutations.current.slice(); if(snapshots!==null && storageStart===storageGeneration.current) setSavedJobs(old=>reconcileSavedJobs(snapshots,old,mutations,bookmarkStart));setJobs(old=>mergeSyncJobs(j,old,syncStartedAt));if(bookmarksResult.status==='fulfilled' && storageStart===storageGeneration.current){bookmarksSyncCommitted.current++;const b=bookmarksResult.value;setBookmarks(reconcileBookmarks(Array.isArray(b)?b:b.bookmarks,bookmarkMutations.current,bookmarkStart))}setError('');setSelected(old=>old ? mergeSyncJobs(j,[old],syncStartedAt).find(job=>String(job.id)===String(old.id)) || null : null);const statuses=result.portalStatuses;setMeta({...m,portals:statuses.map(p=>({name:p.name,status:p.status,lastSynced:p.lastSyncedAt,error:p.error,fetchedCount:p.fetchedCount}))}); const ok=statuses.filter(p=>p.status==='ok').length; setSyncStatus(ok > 0 && ok === statuses.length ? 'Sync complete' : ok > 0 ? 'Sync partially failed' : 'Sync failed'); setNotice(ok===statuses.length && ok>0?(snapshots===null?'Sync succeeded, but saved snapshots could not be refreshed.':'Sync succeeded.'):ok>0?(snapshots===null?'Sync partially failed. Saved snapshots could not be refreshed.':'Sync partially failed. Retained listings may be stale.'):(snapshots===null?'Sync failed. Saved snapshots could not be refreshed.':'Sync failed. Retained listings may be stale.'))}catch{if(syncId===syncGeneration.current){setSyncStatus('Sync failed');setNotice('Could not sync portals. Please try again.')}}finally{if(syncGeneration.current===syncId || (committed && syncGeneration.current===syncId+1))setSyncing(false)}};
 return <><GridBackground/>
 <header className="sticky-header">
  <div className="header wrap">
   <a href="#top" className="brand" aria-label={T('Bharat Exam Radar', 'भारत परीक्षा रडार')} onClick={event => {
    event.preventDefault()
    switchView('all')
   }}>
    <span className="brand-icon"><Radar size={21} aria-hidden="true"/></span>
    <span className="brand-name">{T('BHARAT', 'भारत')} <b>{T('EXAM RADAR', 'परीक्षा रडार')}</b></span>
   </a>
   <button className="profile-button header-search" aria-keyshortcuts="Meta+K Control+K" onClick={() => setPaletteOpen(true)}>{T('Search', 'खोजें')}</button>
   <button className="profile-button" aria-current={view === 'roadmaps' ? 'page' : undefined}
    onClick={() => switchView('roadmaps')}>
    {T('Roadmaps', 'तैयारी की योजनाएँ')}
   </button>
   <button className="profile-button" aria-current={view === 'saved' ? 'page' : undefined} onClick={() => switchView('saved')}>
    {T('Saved', 'सहेजी गई')}{savedCount > 0 && <span className="count-badge">{savedCount}</span>}
   </button>
   <button className="profile-button header-preferences" aria-label={T('Preferences', 'प्राथमिकताएँ')} onClick={() => setProfileOpen(true)}>
    <UserRound size={18} aria-hidden="true"/><span>{T('Preferences', 'प्राथमिकताएँ')}</span>
   </button>
  </div>
 </header>
 <main id="top">
 {view !== 'roadmaps' && <div id="opportunities" className="quick-filter-area wrap">
  <section className="instant-picker" aria-label={T('Filter by state and sector', 'राज्य और क्षेत्र के अनुसार फ़िल्टर करें')}>
   <div className="instant-picker-fields">
    <div className="instant-picker-field">
     <label htmlFor="quick-state">{T('State / UT', 'राज्य / केंद्र शासित प्रदेश')}</label>
     <select id="quick-state" value={filters.state} onChange={event => selectState(event.target.value)}>
      <option value="">{T('All states & UTs', 'सभी राज्य और केंद्र शासित प्रदेश')}</option>
      {filters.state && !states.includes(filters.state) && <option value={filters.state}>{filters.state}</option>}
      {states.map(state => <option key={state} value={state}>{T(state, quickStates.find(([name]) => name === state)?.[1] ?? state)}</option>)}
     </select>
     <div className="instant-picker-options" role="group" aria-label={T('State shortcuts', 'राज्य शॉर्टकट')}>
      {quickStates.map(([state, hindi]) => <button key={state} type="button" aria-pressed={filters.state === state}
       onClick={() => selectState(filters.state === state ? '' : state)}>{T(state, hindi)}</button>)}
     </div>
    </div>
    <div className="instant-picker-field">
     <label htmlFor="quick-sector">{T('Sector', 'क्षेत्र')}</label>
     <select id="quick-sector" value={selectedCategory} onChange={event => selectSector(event.target.value)}>
      <option value="">{T('All sectors', 'सभी क्षेत्र')}</option>
      {categories.map(category => <option key={category} value={category}>{category}</option>)}
     </select>
     <div className="instant-picker-options" role="group" aria-label={T('Sector shortcuts', 'क्षेत्र शॉर्टकट')}>
      {['SSC', 'Banking', 'Railways', 'State PSC', 'Police'].map(category => <button key={category} type="button" aria-pressed={selectedCategory === category}
       onClick={() => selectSector(selectedCategory === category ? '' : category)}>{category}</button>)}
     </div>
    </div>
   </div>
   <div className="instant-picker-summary">
    <strong role="status">{resultsLoading ? T('Finding notices', 'सूचनाएँ खोजी जा रही हैं') : error && view !== 'saved' ? T('Notices unavailable', 'सूचनाएँ उपलब्ध नहीं हैं') : noticeCount}</strong>
    <span className="scope-indicator">{scopeLabel}</span>
    {filters.state && filters.level === 'All' && <label className="national-toggle">
     <input type="checkbox" checked={filters.includeNational}
      onChange={event => setFilters({ ...filters, includeNational: event.target.checked })}/>
     {T('Include All-India exams', 'अखिल भारतीय परीक्षाएँ शामिल करें')}
    </label>}
   </div>
  </section>
  <div className="eligibility-strip" role="group" aria-label={T('Eligibility and urgency', 'पात्रता और अंतिम तिथि')}>
   <div className="eligibility-options">
    {quickFilters.map(([id, label]) => <button key={id} type="button"
     aria-label={id === 'week' ? label : undefined}
     aria-pressed={id === 'eligible' ? eligibilitySelected : !eligibilitySelected &&
      (id === 'week' ? filters.urgency === id : !filters.urgency && status === id)}
     onClick={() => selectQuickFilter(id)}>
     {id === 'week' ? <><span className="week-full">{label}</span><span className="week-short">{T('This Week', 'इस सप्ताह')}</span></> : label}
    </button>)}
   </div>
   <button ref={filterTriggerRef} type="button" aria-haspopup="dialog" aria-expanded={drawer} aria-controls="filter-drawer"
    onClick={() => setDrawer(true)}>
    <SlidersHorizontal size={16} aria-hidden="true"/> {T('Filters', 'फ़िल्टर')}
    {activeFilters.length > 0 && <span className="count-badge">{activeFilters.length}</span>}
   </button>
  </div>
 </div>}
 {view==='forYou'&&!configuredProfile&&<div className="preference-strip wrap">{T('Set your age or qualification preferences to filter notices.', 'सूचनाएँ फ़िल्टर करने के लिए अपनी आयु या योग्यता दर्ज करें।')} <button onClick={()=>setProfileOpen(true)}>{T('Set preferences', 'प्राथमिकताएँ तय करें')}</button></div>}{view==='roadmaps'?<div id="roadmap-view" className="roadmap-view"><RoadmapHub activeJob={roadmapJob} onViewNotices={query=>{setView('all');setFilters({...defaultFilters,search:query});scheduleScroll()}}/></div>:<section className="listings wrap">{notice && <p className="notice" role="status">{T(notice, hindiMessages[notice] ?? notice)}</p>}<div className="results">{activeFilters.length>0&&<div className="active-filters">{activeFilters.map((x,i)=><button key={i} onClick={x.remove}>{filterLabel(x.label, lang)} ×</button>)}<button onClick={clearFilters}>{T('Clear all', 'सभी हटाएँ')}</button></div>}<div className="results-heading">
  <div className="scope-switcher" role="group" aria-label={T('Notice scope', 'सूचनाओं का दायरा')}>
   {scopes.map(([id, label]) => <button key={id} aria-pressed={view === id} disabled={id === 'state' && !profileReady} onClick={() => switchView(id)}>{label}</button>)}
  </div>
  <select className="mobile-scope-picker" aria-label={T('Notice scope', 'सूचनाओं का दायरा')} value={eligibilitySelected ? 'all' : view}
   onChange={event => {
    const scope = scopes.find(([id]) => id === event.target.value)
    if (scope) switchView(scope[0])
   }}>
   {scopes.map(([id, label]) => <option value={id} key={id} disabled={id === 'state' && !profileReady}>{label}</option>)}
  </select>
 </div>{resultsLoading?<div className="jobs-grid">{Array.from({length:4},(_,i)=><div className="skeleton" key={i}><div/><div/><div/></div>)}</div>:error && view!=='saved'?<div className="empty-state"><h3>{T('We couldn’t reach the radar.', 'परीक्षा रडार से संपर्क नहीं हो सका।')}</h3><p>{T(error, hindiMessages[error] ?? error)}</p><button className="secondary-button" onClick={()=>window.location.reload()}>{T('Try again', 'फिर से कोशिश करें')}</button></div>:filtered.length?<LayoutGroup><motion.div layout={!reduced} className="jobs-grid"><AnimatePresence mode="popLayout">{filtered.slice(0,visibleCount).map((job,i)=>{const matchScore = view === 'forYou' ? computeMatchScore(job, configuredProfile) : undefined; return <motion.div layout={!reduced} key={job.id} initial={reduced?false:{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={reduced?{}:{opacity:0,scale:.97}} transition={{layout:{type:'spring',stiffness:320,damping:28},opacity:{duration:.2,delay:reduced?0:Math.min(i*.025,.3)}}}><JobCard job={job} lang={lang} matchScore={matchScore ?? undefined} onUrgency={isConfirmedUrgency(job, 'week') ? applyUrgency : undefined} eligibilityMatch={view === 'forYou' && !!configuredProfile && badgeEligibilityMatches(job, configuredProfile.qualification, configuredProfile.age)} bookmarked={bookmarks.some(id=>String(id)===String(job.id))} onBookmark={()=>void bookmark(job)} onOpen={()=>setSelected(job)}/>{matchScore === null && <p className="match-unavailable muted">{T('Match unavailable', 'प्रोफ़ाइल से मेल की जानकारी उपलब्ध नहीं है')}</p>}</motion.div>})}</AnimatePresence></motion.div>{visibleCount<filtered.length&&<button className="secondary-button" onClick={()=>setVisibleCount(count=>count+24)}>{T(`Show more (${filtered.length - visibleCount} remaining)`, `और दिखाएँ (${filtered.length - visibleCount} शेष)`)}</button>}</LayoutGroup>:<div className="empty-state"><Menu size={27}/><h3>{T('No notices found', 'कोई सूचना नहीं मिली')}</h3>{view==='saved' && savedCount===0?<><p>{T('No saved notices yet', 'अभी कोई सूचना सहेजी नहीं गई है')}</p><button className="secondary-button" onClick={()=>{setView('all');setFilters(defaultFilters);scheduleScroll()}}>{T('Browse all notices', 'सभी सूचनाएँ देखें')}</button></>:view!=='saved' && jobs.length===0?<><p>{T('No listings available yet. Verify extracted links and eligibility at the source.', 'अभी कोई सूचना उपलब्ध नहीं है। लिंक और पात्रता की पुष्टि आधिकारिक स्रोत से करें।')}</p><button className="secondary-button" onClick={()=>void sync()} disabled={syncing}>{import.meta.env.VITE_CF_DEPLOY ? T('Refresh listings', 'सूचनाएँ अपडेट करें') : T('Sync portals', 'पोर्टल सिंक करें')}</button></>:<><p>{T('Try another search or clear your filters to see more.', 'और सूचनाएँ देखने के लिए कुछ और खोजें या फ़िल्टर हटाएँ।')}</p><button className="secondary-button" onClick={clearFilters}>{T('Clear filters', 'फ़िल्टर हटाएँ')}</button></>}</div>}</div></section>}{view !== 'roadmaps' && !!meta.trending?.length && <details className="trending-disclosure wrap"><summary>{T('Trending notices', 'चर्चित सूचनाएँ')}</summary><TrendingTicker items={meta.trending || []} onSelect={item=>{const match=findTrendingJob(jobs,item); if(match){setSelected(match);return} setView('all');setFilters({...defaultFilters,search:item.title});scheduleScroll()}}/></details>}</main><footer className="wrap footer"><SyncStatusBar meta={meta} sync={sync} syncing={syncing} syncStatus={T(syncStatus, hindiMessages[syncStatus] ?? syncStatus)}/>
 <p className="footer-disclaimer">{T('Notices are automated leads and not verified — please verify dates, fees, and eligibility at the official source.', 'ये सूचनाएँ अपने आप इकट्ठी की जाती हैं और सत्यापित नहीं हैं। तिथियों, शुल्क और पात्रता की पुष्टि आधिकारिक स्रोत से करें।')}</p>
 <button type="button" className="profile-button" lang={lang === 'hi' ? 'en' : 'hi'}
  onClick={toggleLanguage}>
  {T('हिन्दी', 'English')}
 </button>
 </footer><CommandPalette open={paletteOpen} setOpen={setPaletteOpen} jobs={jobs} onJob={setSelected} onFilter={(patch, saved)=>{setView(saved?'saved':'all');setFilters({...defaultFilters,...patch,categories:patch.categories?.slice(0, 1) ?? [],hideExpired:!saved});scheduleScroll()}}/>{selected&&<JobDetailModal job={selected} onOpenRoadmap={job=>{setRoadmapJob(job);setSelected(null);setView('roadmaps');scheduleScroll('roadmap-view')}} syncGeneration={generation} currentSyncGeneration={syncGeneration} onEnrich={async updated=>{if(generation!==syncGeneration.current)return;if(bookmarks.some(id=>String(id)===String(updated.id)))try{await api.mergeSavedJobs([updated])}catch{/* Keep the enriched job in memory if snapshot persistence fails. */}if(generation!==syncGeneration.current)return;setJobs(old=>uniqueJobs(updateJob(old,updated)));setSavedJobs(old=>updateJob(old,updated));setSelected(old=>old && String(old.id)===String(updated.id)?updated:old)}} close={()=>setSelected(null)} bookmarked={bookmarks.some(id=>String(id)===String(selected.id))} onBookmark={()=>void bookmark(selected)} previous={filtered.findIndex(j=>j.id===selected.id)>0?()=>setSelected(filtered[filtered.findIndex(j=>j.id===selected.id)-1]):undefined} next={filtered.findIndex(j=>j.id===selected.id)>=0&&filtered.findIndex(j=>j.id===selected.id)<filtered.length-1?()=>setSelected(filtered[filtered.findIndex(j=>j.id===selected.id)+1]):undefined}/ >}{profileOpen&&<ProfileModal profile={profile||emptyProfile} close={()=>setProfileOpen(false)} save={async p=>{const normalized = normalizeProfile(p) ?? emptyProfile; await api.saveProfile(normalized);profileMutationGeneration.current++;setProfile(normalized)}}/>}<dialog
  id="filter-drawer"
  ref={drawerRef}
  className="drawer"
  aria-label={T('Filters', 'फ़िल्टर')}
  onCancel={event => {
   event.preventDefault()
   setDrawer(false)
  }}
  onPointerDown={event => {
   backdropPress.current = event.target === event.currentTarget
  }}
  onClick={event => {
   if (!backdropPress.current || event.target !== event.currentTarget) return
   const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
   if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
    setDrawer(false)
   }
  }}
  onKeyDown={event => {
   const first = drawerCloseRef.current
   const last = drawerDoneRef.current
   if (event.key === 'Tab' && ((event.shiftKey && event.target === first) || (!event.shiftKey && event.target === last))) {
    event.preventDefault()
    const destination = event.shiftKey ? last : first
    destination?.focus()
   }
   if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    event.stopPropagation()
   }
  }}
 >
  {drawer && <>
   <button ref={drawerCloseRef} className="drawer-close" onClick={() => setDrawer(false)}><X size={18} aria-hidden="true"/> {T('Close', 'बंद करें')}</button>
   <FilterSidebar filters={filters} setFilters={updateSidebarFilters} baseline={baseline} clear={clearFilters} hasCenters={hasCenters} hasDeadlines={hasDeadlines}/>
   <button ref={drawerDoneRef} className="primary-button drawer-done" onClick={() => setDrawer(false)}>{T(`Show ${noticeCount}`, `${noticeCount} दिखाएँ`)}</button>
  </>}
 </dialog></> }
