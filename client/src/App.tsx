import { CommandPalette } from './components/CommandPalette'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Menu, Radar, SlidersHorizontal, UserRound, X } from 'lucide-react'
import { api, pickFresherJob } from './api'
import { categories, defaultFilters, emptyProfile, type Filters, type Job, type Meta, type Profile, type TrendingItem } from './types'
import { CountUp } from './components/reactbits/CountUp'
import RoadmapHub from './components/RoadmapHub'
import { FilterSidebar, getActiveFilters, type NoticeFilters } from './components/FilterSidebar'
import { JobCard, validCalendarDay } from './components/JobCard'
import { JobDetailModal } from './components/JobDetailModal'
import { ProfileModal } from './components/ProfileModal'
import { SyncStatusBar } from './components/SyncStatusBar'
import { TrendingTicker } from './components/TrendingTicker'
import { GridBackground } from './components/reactbits/GridBackground'
const primaryCategories = ['UPSC', 'SSC', 'Banking', 'Railways', 'Defence', 'State PSC', 'Police', 'Teaching']
const dayMs = 86_400_000
const istOffset = 330 * 60_000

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
export function explicitEligibilityMatches(job: Job, qualification: string, age: number | ''): boolean {
 return (!qualification || !!job.qualification?.includes(qualification)) &&
   (age === '' || (!!job.minAge && !!job.maxAge && age >= job.minAge && age <= job.maxAge))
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
export function rankForYou(jobs: Job[], profile: Profile | null): Job[] {
 const strict = jobs.filter(job => matchesProfile(job, profile))
 const normalized = normalizeProfile(profile)
 return (strict.length ? strict : jobs)
  .map(job => ({ job, ...matchEvidence(job, normalized) }))
  .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.comparable - a.comparable)
  .map(({ job }) => job)
}
export default function App() { const [filters,setFilters]=useState(readFilters); const [jobs,setJobs]=useState<Job[]>([]); const [savedJobs,setSavedJobs]=useState<Job[]>([]); const [savedJobsLoaded,setSavedJobsLoaded]=useState(false); const [meta,setMeta]=useState<Meta>({}); const [bookmarks,setBookmarks]=useState<(string|number)[]>([]); const [profile,setProfile]=useState<Profile|null>(null); const [loading,setLoading]=useState(true); const [error,setError]=useState(''); const [notice,setNotice]=useState(''); const [selected,setSelected]=useState<Job|null>(null); const [roadmapJob,setRoadmapJob]=useState<Job|null>(null); const [profileOpen,setProfileOpen]=useState(false); const [drawer,setDrawer]=useState(false); const [paletteOpen,setPaletteOpen]=useState(false); const [syncing,setSyncing]=useState(false); const [view,setView]=useState<'all'|'state'|'forYou'|'saved'|'roadmaps'>('all'); const [quickState,setQuickState]=useState('Bihar'); const [visibleCount,setVisibleCount]=useState(24); const reduced=useReducedMotion();
 const profileMutationGeneration=useRef(0); const pendingBookmarks=useRef(new Set<string>()); const bookmarkMutations=useRef<BookmarkMutation[]>([]); const bookmarkSequence=useRef(0); const syncGeneration=useRef(0); const syncCommitted=useRef(0); const bookmarksSyncCommitted=useRef(0); const [generation,setGeneration]=useState(0);
 const [todayKey,setTodayKey]=useState(()=>istToday());
 const configuredProfile = hasConfiguredPreferences(profile) ? profile : null
 const [ageError, setAgeError] = useState('')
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
 useEffect(() => {
  if (!drawer || !drawerRef.current) return
  const dialog = drawerRef.current
  const trigger = filterTriggerRef.current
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
   dialog.close()
   document.body.style.overflow = previousOverflow
   trigger?.focus({ preventScroll: true })
  }
 }, [drawer])

 useEffect(()=>{let active=true; const onStorage=(event:StorageEvent)=>{if(event.key!==null && !event.key.startsWith('bharat-exam-radar:bookmarks'))return; const storageVersion=++storageGeneration.current; const start=++bookmarkSequence.current; bookmarksSyncCommitted.current++; setBookmarks(api.localBookmarks()); void api.savedJobs().then(snapshots=>{if(active && storageVersion===storageGeneration.current) setSavedJobs(old=>reconcileSavedJobs(snapshots,old,bookmarkMutations.current.slice(),start))}).catch(()=>{})}; window.addEventListener('storage',onStorage); return ()=>{active=false;window.removeEventListener('storage',onStorage)}},[]);
 useEffect(()=>{ const now=Date.now(); const midnight=Date.parse(istToday(now)+'T00:00:00Z') + 86400000 - 330*60000; const timeout=setTimeout(()=>setTodayKey(istToday()),Math.max(1,midnight-now)); return ()=>clearTimeout(timeout) },[todayKey]);
 useEffect(()=>{ const load=async()=>{const profileLoadGeneration=profileMutationGeneration.current; const loadGeneration=syncCommitted.current; const bookmarksLoadGeneration=bookmarksSyncCommitted.current; const storageLoadGeneration=storageGeneration.current; const bookmarkStart=bookmarkSequence.current;
  const loadSnapshots=async()=>{try { const snapshots=await api.savedJobs(); if(isCurrentLoad(loadGeneration,syncCommitted.current) && storageLoadGeneration===storageGeneration.current) setSavedJobs(old=>reconcileSavedJobs(snapshots,old,bookmarkMutations.current.slice(),bookmarkStart)) } catch { if(isCurrentLoad(loadGeneration,syncCommitted.current)) setNotice('Saved snapshots could not be refreshed.') } finally { setSavedJobsLoaded(true) }};
  setBookmarks(reconcileBookmarks(api.localBookmarks(),bookmarkMutations.current,bookmarkStart)); void loadSnapshots();
  const jobsPromise=api.jobs(); const bookmarksPromise=api.bookmarks();
  void bookmarksPromise.then(b=>{if(isCurrentLoad(bookmarksLoadGeneration,bookmarksSyncCommitted.current)) setBookmarks(reconcileBookmarks(Array.isArray(b)?b:b.bookmarks,bookmarkMutations.current,bookmarkStart))}).catch(()=>{if(isCurrentLoad(bookmarksLoadGeneration,bookmarksSyncCommitted.current)) setNotice('Could not load server bookmarks. Showing locally saved notices.')});
  void Promise.allSettled([jobsPromise,bookmarksPromise]).then(async ([j])=>{ if(j.status==='fulfilled' && isCurrentLoad(loadGeneration,syncCommitted.current)) try { await api.mergeSavedJobs(j.value); await loadSnapshots() } catch { if(isCurrentLoad(loadGeneration,syncCommitted.current)) setNotice('Saved snapshots could not be refreshed.') } });
  try { const [j,m,p]=await Promise.allSettled([jobsPromise,api.meta(),api.profile()]); const mergedJobs=j.status==='fulfilled'?j.value:null; if(isCurrentLoad(loadGeneration,syncCommitted.current)) { if(mergedJobs) setJobs(uniqueJobs(mergedJobs)); else setError('Could not load opportunities. Check that the API is running, then refresh.'); if(m.status==='fulfilled') setMeta(m.value); } if(p.status==='fulfilled' && p.value && profileLoadGeneration===profileMutationGeneration.current) setProfile(normalizeProfile(p.value)) } catch { if(isCurrentLoad(loadGeneration,syncCommitted.current)) setError('Could not load opportunities. Check that the API is running, then refresh.') } finally { setLoading(false) } }; void load() },[])
 const selectedCategory = filters.categories[0] || ''
 useEffect(()=>{const q=new URLSearchParams(); if(filters.urgency)q.set('urgency',filters.urgency); if(filters.search)q.set('search',filters.search); if(filters.level!=='All')q.set('level',filters.level); if(filters.state)q.set('state',filters.state); if(selectedCategory)q.set('category',selectedCategory); if(!filters.includeNational)q.set('includeNational','false'); filters.centers.forEach(center=>q.append('center',center)); if(filters.qualification)q.set('qualification',filters.qualification); const age = normalizeAgeParam(filters.age); if(age)q.set('age',age); if(filters.status && !filters.urgency)q.set('status',normalizeStatus(filters.status)); if(filters.sort!=='Latest')q.set('sort',filters.sort); if(filters.bookmarked)q.set('bookmarked','true'); if(!filters.hideExpired)q.set('hideExpired','false'); const query=q.toString(); window.history.replaceState(null,'',`${window.location.pathname}${query?'?'+query:''}${window.location.hash}`) },[filters, selectedCategory]);
 useEffect(()=>{const onPop=()=>setFilters(readFilters()); window.addEventListener('popstate',onPop); return ()=>window.removeEventListener('popstate',onPop)},[])
 useEffect(()=>{if(!selected&&!profileOpen)return; const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){setSelected(null);setProfileOpen(false)}}; window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[selected,profileOpen]);
 const today = validCalendarDay(todayKey) - istOffset; const urgencyDeadline = (value?: string) => { const date = deadline(value); return date >= today ? date : Infinity };
 const hasCenters=!!meta.examCenters?.length||jobs.some(j=>!!j.examCenters?.length); const hasDeadlines=jobs.some(j=>Number.isFinite(urgencyDeadline(j.lastDate)));
 const filtered=useMemo(()=>{const term=filters.search.trim().toLowerCase(); const now=Date.now(); const candidates=jobsForView(jobs,savedJobs,view==='saved'||filters.bookmarked).filter(j=>{return showUnexpired(j,filters,now) && fuzzySearchMatch(j,term) && (filters.level==='All'||j.level===filters.level) && (!filters.state||j.state===filters.state||(filters.includeNational&&j.level==='National')) && (!selectedCategory||selectedCategory===j.category) && (view!=='saved'||bookmarks.some(id=>String(id)===String(j.id))) && (!filters.centers.length||filters.centers.some(center=>j.examCenters?.some(value=>matchesCenter(center,value)))) && explicitEligibilityMatches(j,filters.qualification,normalizeAgeParam(filters.age) ? Number(filters.age) : '') && statusMatches(j,filters.status,now) && (!filters.bookmarked||bookmarks.some(id=>String(id)===String(j.id))) });
  const { urgency } = filters;
  const matching = urgency ? candidates.filter(job => isConfirmedUrgency(job, urgency, now)) : candidates;
  const filtered = view === 'forYou' ? rankForYou(matching, profile) : matching.sort((a,b)=>!filters.status && filters.sort==='Latest' ? (Number(['result','admit_card','answer_key','syllabus'].includes(normalizeStatus(a.status || ''))) - Number(['result','admit_card','answer_key','syllabus'].includes(normalizeStatus(b.status || '')))) || ((b.publishedAt?Date.parse(b.publishedAt):0)-(a.publishedAt?Date.parse(a.publishedAt):0)) : filters.sort==='Closing Soonest'?(urgencyDeadline(a.lastDate)-urgencyDeadline(b.lastDate)):filters.sort==='Most Vacancies'?(b.vacancies||0)-(a.vacancies||0):(b.publishedAt?Date.parse(b.publishedAt):0)-(a.publishedAt?Date.parse(a.publishedAt):0));
  return filtered;
 },[jobs,savedJobs,filters,bookmarks,view,profile,today,selectedCategory]);
 useEffect(()=>setVisibleCount(24),[filters,view,quickState,profile]);
 useEffect(()=>{if(view!=='roadmaps' && !drawerRef.current?.open && !loading && (!error || view==='saved') && filtered.length===0) document.getElementById('opportunities')?.scrollIntoView({behavior:reduced?'auto':'smooth',block:'start'})},[filters,view,loading,error,filtered.length,reduced]);
 const stateBaseline = profile?.homeState || quickState || 'Bihar'
 useEffect(() => {
  if (view === 'state') setFilters(current => current.state === stateBaseline ? current : { ...current, state: stateBaseline })
 }, [view, profile, stateBaseline])
 const baseline = view === 'state' ? { ...defaultFilters, state: stateBaseline }
  : view === 'saved' ? { ...defaultFilters, hideExpired: false } : defaultFilters
 const clearFilters = () => setFilters(baseline)
 const updateSidebarFilters = (next: NoticeFilters) => {
  if (view === 'state' && !next.state) setView('all')
  setFilters({
   ...next,
   categories: next.categories.slice(-1),
   urgency: next.status ? undefined : next.urgency,
  })
 }
 const activeFilters = getActiveFilters({ ...filters, urgency: undefined }, next => updateSidebarFilters({ ...next, urgency: filters.urgency }), baseline)
 if (filters.urgency) activeFilters.unshift({
  label: filters.urgency === 'week' ? 'This Week' : 'Expiring Today',
  remove: () => setFilters(current => ({ ...current, urgency: undefined })),
 })
 const resultsLoading = loading && !(view === 'saved' && savedJobsLoaded)
 const selectCategory = (category: string) => setFilters(current => ({
  ...current, categories: category ? [category] : [],
 }))
 const categoryButton = (category: string) => (
  <button key={category} type="button" aria-pressed={selectedCategory === category}
   onClick={event => {
    selectCategory(category)
    event.currentTarget.closest('details')?.removeAttribute('open')
   }}>{category || 'All'}</button>
 )
 const scopes = [['all', 'All Notices'], ['state', 'My State'], ['forYou', 'For You'], ['saved', 'Saved']] as const
 const statuses = [['', 'All'], ['today', 'Expiring Today'], ['week', 'This Week'], ['admit_card', 'Admit Card'], ['result', 'Result']] as const

 const status = normalizeStatus(filters.status)
 const otherStatus = status && status !== 'admit_card' && status !== 'result'
 const applyUrgency = (urgency: 'today' | 'week') => {
  setFilters(current => ({ ...current, urgency, status: '' }))
  scheduleScroll()
 }
 const savedCount = jobsForView(jobs, savedJobs, true).filter(job => bookmarks.some(id => String(id) === String(job.id))).length
 const countsAvailable = !loading && !error
 const reportedVacancies = jobs.flatMap(job => typeof job.vacancies === 'number' && Number.isFinite(job.vacancies) && job.vacancies >= 0 ? [job.vacancies] : [])
 const portals = meta.portals
 const stats = [
  ['Open Notices', countsAvailable ? activeJobCount(jobs) : null],
  ['Closing This Week', countsAvailable ? jobs.filter(job => isConfirmedUrgency(job, 'week')).length : null],
  ['Reported Vacancies', countsAvailable && reportedVacancies.length ? reportedVacancies.reduce((sum, value) => sum + value, 0) : null],
  ['Portals OK/Reported', portals ? `${portals.filter(portal => portal.status === 'ok').length}/${portals.length}` : null],
 ] as const
 const onOpenPalette=()=>setPaletteOpen(true);
 const switchView=(id:'all'|'state'|'forYou'|'saved'|'roadmaps')=>{ setView(id); setFilters(id==='state'?{...defaultFilters,state:stateBaseline}:{...defaultFilters,hideExpired:id!=='saved'}); scheduleScroll(id === 'roadmaps' ? 'roadmap-view' : 'opportunities') };
 const bookmark=async(job:Job)=>{const id=String(job.id); if(pendingBookmarks.current.has(id))return; pendingBookmarks.current.add(id); const saved=bookmarks.some(id=>String(id)===String(job.id)); try {if(saved)await api.removeBookmark(job.id); else await api.saveBookmark(job.id,job); const mutation={id:job.id,saved:!saved,sequence:++bookmarkSequence.current}; bookmarkMutations.current.push(mutation); setBookmarks(old=>reconcileBookmarks(old,[mutation],0));setSavedJobs(old=>saved?old.filter(item=>String(item.id)!==String(job.id)):uniqueJobs([job,...old]));setNotice('')}catch{setNotice('Could not update bookmark. Please try again.')}finally{pendingBookmarks.current.delete(id)}};
 const sync=async()=>{const storageStart=storageGeneration.current;const syncStartedAt=Date.now();const bookmarkStart=bookmarkSequence.current;const syncId=++syncGeneration.current;let committed=false;setGeneration(syncGeneration.current);setSyncing(true);setSyncStatus('');setNotice('');try{const result=await api.sync();if(syncId!==syncGeneration.current)return;const [jobsResult,metaResult,bookmarksResult]=await Promise.allSettled([api.jobs(),api.meta(),api.bookmarks()]);if(syncId!==syncGeneration.current)return;if(jobsResult.status==='rejected')throw jobsResult.reason;if(metaResult.status==='rejected')throw metaResult.reason;let j=jobsResult.value;const m=metaResult.value;let snapshots:Job[]|null=null;try{j=await api.mergeSavedJobs(j);snapshots=await api.savedJobs()}catch{}if(syncId!==syncGeneration.current)return;syncGeneration.current++;setGeneration(syncGeneration.current);syncCommitted.current++;committed=true;const mutations=bookmarkMutations.current.slice(); if(snapshots!==null && storageStart===storageGeneration.current) setSavedJobs(old=>reconcileSavedJobs(snapshots,old,mutations,bookmarkStart));setJobs(old=>mergeSyncJobs(j,old,syncStartedAt));if(bookmarksResult.status==='fulfilled' && storageStart===storageGeneration.current){bookmarksSyncCommitted.current++;const b=bookmarksResult.value;setBookmarks(reconcileBookmarks(Array.isArray(b)?b:b.bookmarks,bookmarkMutations.current,bookmarkStart))}setError('');setSelected(old=>old ? mergeSyncJobs(j,[old],syncStartedAt).find(job=>String(job.id)===String(old.id)) || null : null);const statuses=result.portalStatuses;setMeta({...m,portals:statuses.map(p=>({name:p.name,status:p.status,lastSynced:p.lastSyncedAt,error:p.error,fetchedCount:p.fetchedCount}))}); const ok=statuses.filter(p=>p.status==='ok').length; setSyncStatus(ok > 0 && ok === statuses.length ? 'Sync complete' : ok > 0 ? 'Sync partially failed' : 'Sync failed'); setNotice(ok===statuses.length && ok>0?(snapshots===null?'Sync succeeded, but saved snapshots could not be refreshed.':'Sync succeeded.'):ok>0?(snapshots===null?'Sync partially failed. Saved snapshots could not be refreshed.':'Sync partially failed. Retained listings may be stale.'):(snapshots===null?'Sync failed. Saved snapshots could not be refreshed.':'Sync failed. Retained listings may be stale.'))}catch{if(syncId===syncGeneration.current){setSyncStatus('Sync failed');setNotice('Could not sync portals. Please try again.')}}finally{if(syncGeneration.current===syncId || (committed && syncGeneration.current===syncId+1))setSyncing(false)}};
 return <><GridBackground/><header className="sticky-header"><div className="header wrap"><a href="#top" className="brand"><span className="brand-icon"><Radar size={21}/></span><span>BHARAT <b>EXAM RADAR</b></span></a><button className="profile-button desktop-roadmaps" onClick={() => switchView(view === 'roadmaps' ? 'all' : 'roadmaps')}>
  {view === 'roadmaps' ? 'Notices' : 'Roadmaps'}
 </button><button className="profile-button header-search" aria-keyshortcuts="Meta+K Control+K" onClick={onOpenPalette}><span>Search<span className="search-shortcut"> / Ctrl/⌘ K</span></span></button>
 <button className="profile-button header-preferences" aria-label="Preferences" onClick={()=>setProfileOpen(true)}><UserRound size={16} aria-hidden="true"/> <span>Preferences</span></button></div></header><main id="top">
 {view !== 'roadmaps' && <div className="quick-filter-area wrap">
  <div className="quick-exams" role="group" aria-label="Exam category">
   <div className="quick-exams-rail">{['', ...primaryCategories].map(categoryButton)}</div>
   <details className="quick-disclosure">
    <summary>More</summary>
    <div className="quick-popover">{categories.filter(category => !primaryCategories.includes(category)).map(categoryButton)}</div>
   </details>
  </div>
  <div className="status-segment" role="group" aria-label="Notice status">
   {statuses.map(([id, label]) => <button key={label} type="button"
    aria-pressed={id === '' ? !filters.urgency && !status :
     id === 'today' || id === 'week' ? filters.urgency === id : !filters.urgency && status === id}
    onClick={() => setFilters(current => ({
     ...current,
     urgency: id === 'today' || id === 'week' ? id : undefined,
     status: id === 'admit_card' || id === 'result' ? id : '',
    }))}>{label}</button>)}
   {otherStatus && <button type="button" aria-pressed="true"
    onClick={() => setFilters(current => ({ ...current, status: '' }))}>
    Other status: {status.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')} ×
   </button>}
  </div>
  <div className="eligibility-strip" role="group" aria-label="Eligibility">
   {['10th', '12th', 'Graduate'].map(qualification => <button key={qualification} type="button"
    aria-pressed={filters.qualification === qualification}
    onClick={() => setFilters(current => ({ ...current, qualification: current.qualification === qualification ? '' : qualification }))}>{qualification}</button>)}
   <details className="quick-disclosure age-disclosure" onToggle={event => { if (!event.currentTarget.open) setAgeError('') }}>
    <summary>{filters.age ? `Age ${filters.age}` : 'Age'}</summary>
    <form key={filters.age} className="quick-popover age-popover" noValidate onSubmit={event => {
     event.preventDefault()
     const form = event.currentTarget
     const input = form.elements.namedItem('age') as HTMLInputElement
     const age = normalizeAgeParam(input.value)
     if (input.validity.badInput || (input.value && !age)) {
      setAgeError('Enter a whole age from 16 to 100.')
      return
     }
     setAgeError('')
     setFilters(current => ({ ...current, age }))
     form.closest('details')?.removeAttribute('open')
    }}>
     <label htmlFor="quick-age">Age (16–100)</label>
     <input id="quick-age" name="age" type="number" min="16" max="100" defaultValue={filters.age}
      onChange={() => setAgeError('')} aria-invalid={!!ageError} aria-describedby={ageError ? 'quick-age-error' : undefined}/>
     <p id="quick-age-error" className="error" role="status">{ageError}</p>
     <button type="submit">Apply</button>
     {filters.age && <button type="button" onClick={event => {
      event.currentTarget.closest('details')?.removeAttribute('open')
      setFilters(current => ({ ...current, age: '' }))
     }}>Clear</button>}
    </form>
   </details>
  </div>
 </div>}
 {view==='state'&&<div className="state-controls wrap">{!profile?.homeState&&<label>State <select value={quickState} onChange={e=>{setQuickState(e.target.value);setFilters({...filters,state:e.target.value})}}>{['Bihar','Uttar Pradesh','Delhi','Rajasthan','Maharashtra'].map(x=><option key={x}>{x}</option>)}</select></label>}<label><input type="checkbox" checked={filters.includeNational} onChange={e=>setFilters({...filters,includeNational:e.target.checked})}/> Include All-India Exams</label></div>}{view==='forYou'&&!configuredProfile&&<div className="preference-strip wrap">Set your age or qualification preferences to filter notices. <button onClick={()=>setProfileOpen(true)}>Set preferences</button></div>}{view==='roadmaps'?<div id="roadmap-view" className="roadmap-view"><RoadmapHub activeJob={roadmapJob} onViewNotices={query=>{setView('all');setFilters({...defaultFilters,search:query});scheduleScroll()}}/></div>:<section className="listings wrap" id="opportunities">{notice && <p className="notice" role="status">{notice}</p>}<div className="listing-layout"><div className="desktop-filter">{!drawer&&<FilterSidebar filters={filters} setFilters={updateSidebarFilters} baseline={baseline} clear={clearFilters} hasCenters={hasCenters} hasDeadlines={hasDeadlines}/>}</div><div className="results">{activeFilters.length>0&&<div className="active-filters">{activeFilters.map((x,i)=><button key={i} onClick={x.remove}>{x.label} ×</button>)}<button onClick={clearFilters}>Clear all</button></div>}<div className="results-heading">
  <strong aria-live="polite">{resultsLoading ? 'Finding notices' : error && view !== 'saved' ? 'Notices unavailable' : `${filtered.length} notice${filtered.length === 1 ? '' : 's'}`}</strong>
  <div className="scope-switcher" role="group" aria-label="Notice scope">
   {scopes.map(([id, label]) => <button key={id} aria-pressed={view === id} onClick={() => switchView(id)}>{label}</button>)}
  </div>
  <select className="mobile-scope-picker" aria-label="Notice scope" value={view}
   onChange={event => {
    const scope = scopes.find(([id]) => id === event.target.value)
    if (scope) switchView(scope[0])
   }}>
   {scopes.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
  </select>
 </div>{resultsLoading?<div className="jobs-grid">{Array.from({length:4},(_,i)=><div className="skeleton" key={i}><div/><div/><div/></div>)}</div>:error && view!=='saved'?<div className="empty-state"><h3>We couldn’t reach the radar.</h3><p>{error}</p><button className="secondary-button" onClick={()=>window.location.reload()}>Try again</button></div>:filtered.length?<LayoutGroup><motion.div layout={!reduced} className="jobs-grid"><AnimatePresence mode="popLayout">{filtered.slice(0,visibleCount).map((job,i)=>{const matchScore = view === 'forYou' ? computeMatchScore(job, configuredProfile) : undefined; return <motion.div layout={!reduced} key={job.id} initial={reduced?false:{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={reduced?{}:{opacity:0,scale:.97}} transition={{layout:{type:'spring',stiffness:320,damping:28},opacity:{duration:.2,delay:reduced?0:Math.min(i*.025,.3)}}}><JobCard job={job} matchScore={matchScore ?? undefined} onUrgency={isConfirmedUrgency(job, 'week') ? applyUrgency : undefined} eligibilityMatch={view === 'forYou' && !!configuredProfile && badgeEligibilityMatches(job, configuredProfile.qualification, configuredProfile.age)} bookmarked={bookmarks.some(id=>String(id)===String(job.id))} onBookmark={()=>void bookmark(job)} onOpen={()=>setSelected(job)}/>{matchScore === null && <p className="match-unavailable muted">Match unavailable</p>}</motion.div>})}</AnimatePresence></motion.div>{visibleCount<filtered.length&&<button className="secondary-button" onClick={()=>setVisibleCount(count=>count+24)}>Show more ({filtered.length-visibleCount} remaining)</button>}</LayoutGroup>:<div className="empty-state"><Menu size={27}/><h3>No notices found</h3>{view==='saved' && savedCount===0?<><p>No saved notices yet</p><button className="secondary-button" onClick={()=>{setView('all');setFilters(defaultFilters);scheduleScroll()}}>Browse all notices</button></>:view!=='saved' && jobs.length===0?<><p>No listings available yet. Verify extracted links and eligibility at the source.</p><button className="secondary-button" onClick={()=>void sync()} disabled={syncing}>{import.meta.env.VITE_CF_DEPLOY?'Refresh listings':'Sync portals'}</button></>:<><p>Try another search or clear your filters to see more.</p><button className="secondary-button" onClick={clearFilters}>Clear filters</button></>}</div>}</div></div></section>}{view !== 'roadmaps' && !!meta.trending?.length && <details className="trending-disclosure wrap"><summary>Trending notices</summary><TrendingTicker items={meta.trending || []} onSelect={item=>{const match=findTrendingJob(jobs,item); if(match){setSelected(match);return} setView('all');setFilters({...defaultFilters,search:item.title});scheduleScroll()}}/></details>}</main><footer className="wrap footer"><SyncStatusBar meta={meta} sync={sync} syncing={syncing} syncStatus={syncStatus}/>
 <div className="kpi-strip">{stats.map(([label,value])=><div className="kpi-card" key={label}><span>{label}</span><strong>{value == null ? '—' : typeof value === 'number' ? <CountUp value={value}/> : value}</strong></div>)}</div>
 <div className="brand"><span className="brand-icon"><Radar size={18}/></span><span>BHARAT <b>EXAM RADAR</b></span></div><span className="footer-disclaimer">Notices are automated leads and not verified — please verify dates, fees, and eligibility at the official source.</span><span>YOUR AMBITION DESERVES DIRECTION.</span><span>MADE FOR INDIA'S ASPIRANTS ✳</span></footer><nav className="mobile-bottom-nav" aria-label="Main navigation">
  <button aria-current={view !== 'saved' && view !== 'roadmaps' ? 'page' : undefined} onClick={() => switchView('all')}>Notices</button>
  <button aria-current={view === 'saved' ? 'page' : undefined} onClick={() => switchView('saved')}>Saved</button>
  <button aria-current={view === 'roadmaps' ? 'page' : undefined} onClick={() => switchView('roadmaps')}>Roadmaps</button>
  <button onClick={onOpenPalette}>Search</button>
  <button ref={filterTriggerRef} aria-expanded={drawer} aria-controls="filter-drawer" onClick={() => {
   if (view === 'roadmaps') switchView('all')
   setDrawer(true)
  }}><SlidersHorizontal size={16} aria-hidden="true"/>Filters</button>
 </nav><CommandPalette open={paletteOpen} setOpen={setPaletteOpen} jobs={jobs} onJob={setSelected} onFilter={(patch, saved)=>{setView(saved?'saved':'all');setFilters({...defaultFilters,...patch,categories:patch.categories?.slice(0, 1) ?? [],hideExpired:!saved});scheduleScroll()}}/>{selected&&<JobDetailModal job={selected} onOpenRoadmap={job=>{setRoadmapJob(job);setSelected(null);setView('roadmaps');scheduleScroll('roadmap-view')}} syncGeneration={generation} currentSyncGeneration={syncGeneration} onEnrich={async updated=>{if(generation!==syncGeneration.current)return;if(bookmarks.some(id=>String(id)===String(updated.id)))try{await api.mergeSavedJobs([updated])}catch{/* Keep the enriched job in memory if snapshot persistence fails. */}if(generation!==syncGeneration.current)return;setJobs(old=>uniqueJobs(updateJob(old,updated)));setSavedJobs(old=>updateJob(old,updated));setSelected(old=>old && String(old.id)===String(updated.id)?updated:old)}} close={()=>setSelected(null)} bookmarked={bookmarks.some(id=>String(id)===String(selected.id))} onBookmark={()=>void bookmark(selected)} previous={filtered.findIndex(j=>j.id===selected.id)>0?()=>setSelected(filtered[filtered.findIndex(j=>j.id===selected.id)-1]):undefined} next={filtered.findIndex(j=>j.id===selected.id)>=0&&filtered.findIndex(j=>j.id===selected.id)<filtered.length-1?()=>setSelected(filtered[filtered.findIndex(j=>j.id===selected.id)+1]):undefined}/ >}{profileOpen&&<ProfileModal profile={profile||emptyProfile} close={()=>setProfileOpen(false)} save={async p=>{const normalized = normalizeProfile(p) ?? emptyProfile; await api.saveProfile(normalized);profileMutationGeneration.current++;setProfile(normalized)}}/>}<dialog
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
  {drawer && <>
   <button className="drawer-close" onClick={() => setDrawer(false)}><X size={18} aria-hidden="true"/> Close</button>
   <FilterSidebar filters={filters} setFilters={updateSidebarFilters} baseline={baseline} clear={clearFilters} hasCenters={hasCenters} hasDeadlines={hasDeadlines}/>
   <button className="primary-button drawer-done" onClick={() => setDrawer(false)}>Show {filtered.length} notice{filtered.length === 1 ? '' : 's'}</button>
  </>}
 </dialog></> }
