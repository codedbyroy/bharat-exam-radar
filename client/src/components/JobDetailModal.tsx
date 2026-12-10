import { formatDate, formatStatus } from './format'
import { noticeSummary } from './summary'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { motion, useReducedMotion } from 'framer-motion'
import { Bookmark, ExternalLink, X } from 'lucide-react'
import { buildRoadmapForJob, isSafeHttpUrl, loadProgress, planForJob, readiness } from '../data/roadmaps'
import type { Job } from '../types'
import './detail-modal.css'
import './roadmap.css'

type LinkKind = 'Apply' | 'Notification PDF' | 'Official site' | 'View notice'

function labelForHost(host: string, kind: LinkKind): string {
 const aggregator = ['freejobalert.com', 'sarkariresult.com', 'rojgarresult.com'].some(domain => host === domain || host.endsWith('.' + domain))
 return `${aggregator ? 'View notice' : kind} on ${host}`
}

export function destinationLabel(url: string, kind: LinkKind): string {
 const safeUrl = isSafeHttpUrl(url)
 return safeUrl ? labelForHost(safeUrl.hostname, kind) : ''
}

export function hasDistinctOfficialLink(sourceUrl: string, urls: (string | undefined | null)[]): boolean {
 const source = isSafeHttpUrl(sourceUrl)
 return !!source && urls.some(value => {
  const url = isSafeHttpUrl(value)
  return !!url && url.hostname !== source.hostname
 })
}

export async function loadCurrentDetail(job: Job, requestGeneration: number, currentGeneration: () => number): Promise<Job | undefined> { const value = await api.jobDetail(job.id); return requestGeneration === currentGeneration() ? { ...job, ...value } : undefined }
export function JobDetailModal({ job: initialJob, close, bookmarked, onBookmark, onEnrich, onOpenRoadmap, previous, next, syncGeneration = 0, currentSyncGeneration, now = Date.now() }: { now?: number; syncGeneration?: number; currentSyncGeneration?: { current: number }; job: Job; close: ()=>void; bookmarked: boolean; onBookmark: ()=>void; onEnrich?: (job: Job)=>void | Promise<void>; onOpenRoadmap?: (job: Job)=>void; previous?: ()=>void; next?: ()=>void }) { const reduced = useReducedMotion(); const closeRef = useRef(close); closeRef.current = close; const closeButtonRef = useRef<HTMLButtonElement>(null); useEffect(()=>{ const previousFocus = document.activeElement as HTMLElement | null; closeButtonRef.current?.focus(); const key = (event: KeyboardEvent)=>{ if(event.key === 'Escape') closeRef.current() }; document.addEventListener('keydown', key); return ()=>{ document.removeEventListener('keydown', key); previousFocus?.focus() } },[]); const enrichRef = useRef(onEnrich); enrichRef.current = onEnrich; const [detail,setDetail] = useState<Job | null>(null); const [loading,setLoading] = useState(false); const [error,setError] = useState(false); const [tab,setTab] = useState(0); const job = detail?.id === initialJob.id && (detail.dateModified ?? '') === (initialJob.dateModified ?? '') && (detail.stageOneHash ?? '') === (initialJob.stageOneHash ?? '') ? detail : initialJob; useEffect(()=>{ setDetail(null); setError(false); if (initialJob.isSample || initialJob.enrichedAt) { setLoading(false); return } let cancelled=false; setLoading(true); loadCurrentDetail(initialJob, syncGeneration, ()=>currentSyncGeneration?.current ?? syncGeneration).then(async updated=>{if(!cancelled && updated){setDetail(updated); await enrichRef.current?.(updated)}}).catch(()=>{if(!cancelled)setError(true)}).finally(()=>{if(!cancelled)setLoading(false)}); return ()=>{cancelled=true} },[initialJob.id, initialJob.enrichedAt, initialJob.dateModified, initialJob.stageOneHash, syncGeneration]);

 const plan = planForJob(job, now)
 const roadmap = buildRoadmapForJob(job)
 const phases = readiness(plan, roadmap, loadProgress())
 const done = phases.reduce((sum, phase) => sum + phase.done, 0)
 const total = phases.reduce((sum, phase) => sum + phase.total, 0)
 const pct = total ? Math.round(100 * done / total) : 0

 const roadmapLabel = job.status?.trim().toLowerCase() === 'syllabus' ? 'Syllabus & Roadmap' : 'Exam Pattern & Roadmap'
 const topics = plan.phases.reduce((sum, phase) => sum + phase.topicIds.length, 0)
 const daysLeft = plan.daysLeftRaw ?? 0
 const weeksLeft = Math.ceil(daysLeft / 7)
 const prepTiming = plan.mode === 'past' ? 'exam window passed'
  : plan.targetSource === 'default' ? '8-week default'
  : `D-${daysLeft} · ${weeksLeft} ${weeksLeft === 1 ? 'week' : 'weeks'} left`

 return <div className="modal-backdrop" onClick={close}><motion.section initial={reduced ? false : { opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 28 }} className="detail-modal detail-modal--responsive" lang="en" role="dialog" aria-modal="true" aria-label={`${job.title} details`} onClick={e=>e.stopPropagation()}><button ref={closeButtonRef} className="close-button detail-modal__close" onClick={close} aria-label="Close details"><X/></button><button className="detail-save detail-modal__save" onClick={onBookmark} aria-pressed={bookmarked}><Bookmark size={16} fill={bookmarked ? "currentColor" : "none"}/> {bookmarked ? "Saved" : "Save"}</button><div className="eyebrow">NOTICE DETAILS {job.isSample && <span>· Sample</span>}</div>
{job.isSample && <p>Sample dates, vacancies, eligibility, centres and links are illustrative.</p>}
<h2>{job.title}</h2><p className="muted">{job.organization}{job.state && ` · Location: ${job.state}`}</p>
{loading && <div className="detail-skeleton" role="status" aria-label="Loading notice details"/>}{error && <p role="status">Could not load additional details. Showing available information.</p>}
{job.title && <div className="prep-cta">
 <p className="prep-cta__timing">Prep plan · {prepTiming}</p>
 <p className="prep-cta__meta">{plan.phases.length} phases · {topics} topics · {pct}% ready</p>
 <button type="button" className="primary-button prep-cta__button" disabled={!onOpenRoadmap} onClick={() => onOpenRoadmap?.(job)}>{onOpenRoadmap ? roadmapLabel : 'Start prep plan'}</button>
</div>}
<div className="detail-tabs detail-modal__tabs" role="tablist" aria-label="Notice details">{['Overview & Dates', 'Vacancy & Fees', 'Selection & Links'].map((label, index)=><button key={label} role="tab" aria-selected={tab===index} aria-controls={`detail-panel-${index}`} id={`detail-tab-${index}`} onClick={()=>setTab(index)}>{tab===index && <motion.span className="detail-tab-indicator" layoutId="detail-tab" transition={reduced ? {duration:0} : {type:'spring',stiffness:320,damping:28}}/>}<span>{label}</span></button>)}</div>
<div role="tabpanel" id="detail-panel-0" aria-labelledby="detail-tab-0" hidden={tab!==0}>
<div className="detail-block"><h3>Quick snapshot</h3>
{job.vacancies != null && job.vacancies > 0 && <div className="detail-row"><span>Vacancies</span><strong>{job.vacancies.toLocaleString('en-IN')}</strong></div>}
{job.qualification?.length ? <div className="detail-row"><span>Qualification</span><strong>{job.qualification.join(', ')}</strong></div> : null}
{job.advtNo && <div className="detail-row"><span>Advt No</span><strong>{job.advtNo}</strong></div>}{job.salary && <div className="detail-row"><span>Pay / Salary</span><strong>{job.salary}</strong></div>}{job.applyMode && <div className="detail-row"><span>Apply Mode</span><strong>{job.applyMode}</strong></div>}
{(!!job.minAge || !!job.maxAge) && <div className="detail-row"><span>Age</span><strong>{job.minAge && job.maxAge ? `${job.minAge}–${job.maxAge}` : job.minAge ? `From ${job.minAge}` : `Up to ${job.maxAge}`}</strong></div>}{job.status && <div className="detail-row"><span>Status</span><strong>{formatStatus(job.status)}</strong></div>}</div>
<div className="detail-block"><h3>About this notice</h3><p>{job.description ? noticeSummary(job.description) : 'See the official notification for complete eligibility and application details.'}</p></div>
<div className="detail-block"><h3>Important dates</h3>{job.publishedAt && <div className="detail-row"><span>Posted Date</span><strong>{formatDate(job.publishedAt)}</strong></div>}{job.examDate && <div className="detail-row"><span>Exam Date</span><strong>{formatDate(job.examDate)}</strong></div>}{job.importantDates?.filter((x,i,rows)=>x.date && !(job.examDate && /exam date/i.test(x.label) && formatDate(x.date)===formatDate(job.examDate)) && rows.findIndex(y=>y.label?.trim().toLowerCase()===x.label?.trim().toLowerCase() && y.date?.trim()===x.date.trim())===i).map((x,i)=><div className="detail-row" key={i}><span>{x.label}</span><strong>{formatDate(x.date)}</strong></div>)}{job.lastDate && !job.importantDates?.some(x=>x.date && /last date/i.test(x.label) && formatDate(x.date)===formatDate(job.lastDate!)) && <div className="detail-row"><span>Last date to apply</span><strong>{formatDate(job.lastDate)}</strong></div>}</div></div>
<div role="tabpanel" id="detail-panel-1" aria-labelledby="detail-tab-1" hidden={tab!==1}><div className="detail-block"><h3>Vacancy & fee breakdown</h3>{[...(job.vacancyBreakdown || []),...(job.fees || [])].length ? [...(job.vacancyBreakdown || []),...(job.fees || [])].map((x,i)=><div className="detail-row" key={i}><span>{x.label}</span><strong>{x.value}</strong></div>) : <p>{job.vacancies != null && job.vacancies > 0 ? `${job.vacancies.toLocaleString('en-IN')} total vacancies. ` : ''}Refer to the official notification for details.</p>}</div></div>
<div role="tabpanel" id="detail-panel-2" aria-labelledby="detail-tab-2" hidden={tab!==2}><div className="detail-block"><h3>Selection process</h3>{job.selectionProcess?.length ? <ol>{job.selectionProcess.map(x=><li key={x}>{x}</li>)}</ol> : <p>Refer to the official notification.</p>}</div>{job.examCenters?.length ? <div className="detail-block"><h3>Exam centres</h3><p>{job.examCenters.join(', ')}</p></div> : null}{job.sourcePortal && <p className="muted">Source: {job.sourcePortal}</p>}</div>
<div className="modal-actions detail-modal__actions">{!onOpenRoadmap && <button type="button" className="secondary-button" hidden disabled>Syllabus, PYQs &amp; Roadmap</button>}<button className="secondary-button" disabled={!previous} onClick={previous}>Previous</button><button className="secondary-button" disabled={!next} onClick={next}>Next</button>{([['Apply',job.applyUrl],['View notice',job.sourceUrl],['Notification PDF',job.notificationUrl],['Official site',job.officialSiteUrl]] as const).flatMap(([kind, value]) => {
 const url = isSafeHttpUrl(value)
 return url ? [{ kind, href: url.href, label: labelForHost(url.hostname, kind) }] : []
}).filter(({ href }, index, links) => links.findIndex(link => link.href === href) === index)
 .map(({ kind, href, label }) => <a key={kind} className={kind === 'Apply' ? 'primary-button' : 'secondary-button'} href={href} target="_blank" rel="noreferrer"><span>{label}</span><ExternalLink size={16}/></a>)}</div></motion.section></div> }
