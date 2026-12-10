import { formatDate, formatDeadlineDate, formatStatus, isDeadlinePast, istDateKey, istToday, parseNoticeDate } from './format'
import { noticeSummary } from './summary'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { motion, useReducedMotion } from 'framer-motion'
import { Bookmark, ExternalLink, X } from 'lucide-react'
import { isSafeHttpUrl, type SafeUrl } from '../data/safeUrl'
import type { Job } from '../types'
import { useI18n } from '../i18n'
import './detail-modal.css'

type LinkKind = 'Apply' | 'Notification PDF' | 'Official site' | 'View notice'

const AGGREGATOR_DOMAINS = [
  'freejobalert.com',
  'sarkariresult.com',
  'rojgarresult.com',
  'indgovtjobs.in',
  'sarkariexam.com',
  'sarkarinaukri.com',
  'fresherslive.com',
]

function isAggregatorDomain(host: string): boolean {
  return AGGREGATOR_DOMAINS.some(domain => host === domain || host.endsWith('.' + domain))
}

function isAggregatorPortalName(portal?: string): boolean {
  if (!portal) return false
  return /\b(?:free\s*job\s*alert|sarkari\s*result|rojgar\s*result|ind\s*govt\s*jobs|sarkari\s*exam|freshers\s*live)\b/i.test(portal)
}

function isBareHomepage(href: string): boolean {
  try {
    const parsed = new URL(href)
    return (parsed.pathname === '/' || parsed.pathname === '') && !parsed.search
  } catch {
    return false
  }
}

function labelForHost(host: string, kind: LinkKind): string {
  return `${isAggregatorDomain(host) ? 'View notice' : kind} on ${host}`
}

export function destinationLabel(url: string, kind: LinkKind): string {
  const safeUrl = isSafeHttpUrl(url)
  return safeUrl ? labelForHost(safeUrl.hostname, kind) : ''
}

function classifyModalLink(
  safeUrl: SafeUrl,
  kind: LinkKind,
  job: Job,
  sourceHost?: string,
): { kind: LinkKind; label: string; isDirectApply: boolean } {
  const aggregator = isAggregatorDomain(safeUrl.hostname) ||
    (isAggregatorPortalName(job.sourcePortal) && !!sourceHost && safeUrl.hostname === sourceHost)
  if (aggregator) {
    return { kind: 'View notice', label: `View notice on ${safeUrl.hostname}`, isDirectApply: false }
  }
  if (isBareHomepage(safeUrl.href)) {
    return { kind: 'Official site', label: `Official site on ${safeUrl.hostname}`, isDirectApply: false }
  }
  return {
    kind,
    label: `${kind} on ${safeUrl.hostname}`,
    isDirectApply: kind === 'Apply',
  }
}

export function hasDistinctOfficialLink(sourceUrl: string, urls: (string | undefined | null)[]): boolean {
  const source = isSafeHttpUrl(sourceUrl)
  return !!source && urls.some(value => {
    const url = isSafeHttpUrl(value)
    return !!url && url.hostname !== source.hostname
  })
}

export async function loadCurrentDetail(job: Job, requestGeneration: number, currentGeneration: () => number): Promise<Job | undefined> {
  const value = await api.jobDetail(job.id)
  return requestGeneration === currentGeneration() ? { ...job, ...value } : undefined
}

function isClosingDateLabel(label?: string): boolean {
  return !!label && /\b(?:last\s*date|closing\s*date|end\s*date|apply\s*(?:till|until|by)|deadline)\b/i.test(label)
}

function isApplicationClosingLabel(label?: string): boolean {
  return isClosingDateLabel(label) && !/\b(?:fee|correction|objection|admit\s*card|result|exam)\b/i.test(label || '')
}

function prepareImportantDates(job: Job): {
  rows: { label: string; date: string }[]
  showTrailingLastDate: boolean
} {
  const examDayKey = istDateKey(job.examDate)
  const lastParsed = parseNoticeDate(job.lastDate)
  const lastDayKey = lastParsed?.istDayKey || istDateKey(job.lastDate)

  const candidates = (job.importantDates ?? []).flatMap(row => {
    if (!row?.date) return []
    const parsed = parseNoticeDate(row.date)
    const rowDayKey = parsed?.istDayKey || istDateKey(row.date)
    if (job.examDate && /exam date/i.test(row.label) && (rowDayKey ? rowDayKey === examDayKey : formatDate(row.date) === formatDate(job.examDate))) {
      return []
    }
    if (lastParsed?.hasTime && isApplicationClosingLabel(row.label) && parsed && !parsed.hasTime && rowDayKey === lastDayKey) {
      return [{ label: row.label, date: job.lastDate! }]
    }
    return [{ label: row.label, date: row.date }]
  })

  const slotOrder: string[] = []
  const bySlot = new Map<string, { label: string; date: string; parsed: ReturnType<typeof parseNoticeDate> }[]>()
  for (const row of candidates) {
    const parsed = parseNoticeDate(row.date)
    const slotKey = JSON.stringify([row.label?.trim().toLowerCase() ?? '', parsed?.istDayKey || row.date.trim()])
    let bucket = bySlot.get(slotKey)
    if (!bucket) {
      bucket = []
      bySlot.set(slotKey, bucket)
      slotOrder.push(slotKey)
    }
    const trimmed = row.date.trim()
    if (bucket.some(existing => existing.date.trim() === trimmed)) continue
    if (parsed?.hasTime) {
      const timed = bucket.filter(existing => existing.parsed?.hasTime)
      if (!timed.some(existing => existing.parsed?.timestampMs === parsed.timestampMs)) {
        timed.push({ ...row, parsed })
      }
      bySlot.set(slotKey, timed)
    } else if (!bucket.some(existing => existing.parsed?.hasTime) && bucket.length === 0) {
      bucket.push({ ...row, parsed })
    }
  }

  const rows = slotOrder.flatMap(key => (bySlot.get(key) ?? []).map(({ label, date }) => ({ label, date })))
  const showTrailingLastDate = Boolean(
    job.lastDate &&
    !rows.some(row => {
      if (!row.date || !isApplicationClosingLabel(row.label)) return false
      const rp = parseNoticeDate(row.date)
      const sameDay = (rp?.istDayKey && rp.istDayKey === lastDayKey) || formatDate(row.date) === formatDate(job.lastDate!)
      if (!sameDay) return false
      return !lastParsed?.hasTime || Boolean(rp?.hasTime)
    }),
  )
  return { rows, showTrailingLastDate }
}

export function JobDetailModal({
  job: initialJob,
  close,
  bookmarked,
  onBookmark,
  bookmarkError,
  onRetryBookmark,
  onEnrich,
  onOpenRoadmap,
  previous,
  next,
  syncGeneration = 0,
  currentSyncGeneration,
  now = Date.now(),
}: {
  syncGeneration?: number
  currentSyncGeneration?: { current: number }
  job: Job
  close: () => void
  bookmarked: boolean
  onBookmark: () => void
  bookmarkError?: string
  onRetryBookmark?: () => void
  onEnrich?: (job: Job) => void | Promise<void>
  onOpenRoadmap?: (job: Job) => void
  previous?: () => void
  next?: () => void
  now?: number
}) {
  const reduced = useReducedMotion()
  const { t } = useI18n()
  const closeRef = useRef(close)
  closeRef.current = close
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    closeButtonRef.current?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      previousFocus?.focus()
    }
  }, [])

  const enrichRef = useRef(onEnrich)
  enrichRef.current = onEnrich
  const [detail, setDetail] = useState<Job | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [tab, setTab] = useState(0)

  const job = detail?.id === initialJob.id &&
    (detail.dateModified ?? '') === (initialJob.dateModified ?? '') &&
    (detail.stageOneHash ?? '') === (initialJob.stageOneHash ?? '')
    ? detail
    : initialJob

  useEffect(() => {
    setDetail(null)
    setError(false)
    if (initialJob.isSample || initialJob.enrichedAt) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    loadCurrentDetail(initialJob, syncGeneration, () => currentSyncGeneration?.current ?? syncGeneration)
      .then(async updated => {
        if (!cancelled && updated) {
          setDetail(updated)
          await enrichRef.current?.(updated)
        }
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [initialJob.id, initialJob.enrichedAt, initialJob.dateModified, initialJob.stageOneHash, syncGeneration])

  const sourceHost = isSafeHttpUrl(job.sourceUrl)?.hostname
  const modalLinks = (
    [
      ['Apply', job.applyUrl],
      ['View notice', job.sourceUrl],
      ['Notification PDF', job.notificationUrl],
      ['Official site', job.officialSiteUrl],
    ] as const
  )
    .flatMap(([rawKind, value]) => {
      const safe = isSafeHttpUrl(value)
      if (!safe) return []
      const classified = classifyModalLink(safe, rawKind, job, sourceHost)
      return [{ ...classified, href: safe.href }]
    })
    .filter(({ href }, index, links) => links.findIndex(link => link.href === href) === index)

  const hasDirectApplyLink = modalLinks.some(link => link.isDirectApply)
  const { rows: importantDateRows, showTrailingLastDate } = prepareImportantDates(job)
  const parsedLastDate = parseNoticeDate(job.lastDate)
  const parsedStartDate = parseNoticeDate(job.startDate)
  const todayDayMs = Date.parse(`${istToday(now)}T00:00:00Z`)
  const startInFuture = parsedStartDate
    ? (parsedStartDate.hasTime ? now < parsedStartDate.timestampMs : parsedStartDate.dayMs > todayDayMs)
    : false
  const normalizedJobStatus = (job.status || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  const displayStatus = parsedLastDate &&
    ['active', 'open', 'closing_soon', 'upcoming', 'unverified'].includes(normalizedJobStatus) &&
    isDeadlinePast(parsedLastDate, now)
    ? 'closed'
    : normalizedJobStatus === 'upcoming' && parsedStartDate && !startInFuture
      ? 'active'
      : job.status

  return (
    <div className="modal-backdrop" onClick={close}>
      <motion.section
        initial={reduced ? false : { opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="detail-modal detail-modal--responsive"
        role="dialog"
        aria-modal="true"
        aria-label={`${job.title} details`}
        onClick={e => e.stopPropagation()}
      >
        <button ref={closeButtonRef} className="close-button detail-modal__close" onClick={close} aria-label="Close details">
          <X />
        </button>
        <div className="detail-modal__save-group">
          <button className="detail-save detail-modal__save" onClick={onBookmark} aria-pressed={bookmarked}>
            <Bookmark size={16} fill={bookmarked ? 'currentColor' : 'none'} /> {bookmarked ? t('savedTag') : t('save')}
          </button>
          {bookmarkError && (
            <div className="detail-bookmark-error" role="alert">
              <span>{bookmarkError}</span>
              <button type="button" className="text-button" onClick={onRetryBookmark ?? onBookmark}>
                Retry
              </button>
            </div>
          )}
        </div>
        <div className="eyebrow">NOTICE DETAILS {job.isSample && <span>· Sample</span>}</div>
        {job.isSample && <p>Sample dates, vacancies, eligibility, centres and links are illustrative.</p>}
        <h2>{job.title}</h2>
        <p className="muted">{job.organization}{job.state && ` · Location: ${job.state}`}</p>
        {loading && <div className="detail-skeleton" role="status" aria-label="Loading notice details" />}
        {error && <p role="status">Could not load additional details. Showing available information.</p>}
        <div className="detail-tabs detail-modal__tabs" role="tablist" aria-label="Notice details">
          {[t('overviewDates'), t('vacancyFees'), t('selectionLinks')].map((label, index) => (
            <button
              key={label}
              role="tab"
              aria-selected={tab === index}
              aria-controls={`detail-panel-${index}`}
              id={`detail-tab-${index}`}
              onClick={() => setTab(index)}
            >
              {tab === index && (
                <motion.span
                  className="detail-tab-indicator"
                  layoutId="detail-tab"
                  transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 28 }}
                />
              )}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div role="tabpanel" id="detail-panel-0" aria-labelledby="detail-tab-0" hidden={tab !== 0}>
          <div className="detail-block">
            <h3>Quick snapshot</h3>
            {job.vacancies != null && job.vacancies > 0 && (
              <div className="detail-row"><span>{t('vacancies')}</span><strong>{job.vacancies.toLocaleString('en-IN')}</strong></div>
            )}
            {job.qualification?.length ? (
              <div className="detail-row"><span>{t('qualification')}</span><strong>{job.qualification.join(', ')}</strong></div>
            ) : null}
            {job.category && <div className="detail-row"><span>{t('all')} category</span><strong>{job.category}</strong></div>}
            {job.womenOnly && <div className="detail-row"><span>{t('womenOnly')}</span><strong>{t('womenOnlyTag')}</strong></div>}
            {job.womenFriendly && !job.womenOnly && <div className="detail-row"><span>{t('womenFriendly')}</span><strong>{t('womenFriendlyTag')}</strong></div>}
            {job.ageRelaxation && (job.ageRelaxation.scSt || job.ageRelaxation.obc || job.ageRelaxation.exServicemen) && (
              <div className="detail-row">
                <span>{t('agePrefix')} relaxation</span>
                <strong>{[job.ageRelaxation.scSt ? `SC/ST +${job.ageRelaxation.scSt}` : null, job.ageRelaxation.obc ? `OBC +${job.ageRelaxation.obc}` : null, job.ageRelaxation.exServicemen ? `Ex-servicemen +${job.ageRelaxation.exServicemen}` : null].filter(Boolean).join(', ')}</strong>
              </div>
            )}
            {job.advtNo && <div className="detail-row"><span>{t('advtNo')}</span><strong>{job.advtNo}</strong></div>}
            {job.salary && <div className="detail-row"><span>{t('paySalary')}</span><strong>{job.salary}</strong></div>}
            {job.applyMode && <div className="detail-row"><span>{t('applyMode')}</span><strong>{job.applyMode}</strong></div>}
            {(!!job.minAge || !!job.maxAge) && (
              <div className="detail-row">
                <span>{t('age')}</span>
                <strong>{job.minAge && job.maxAge ? `${job.minAge}–${job.maxAge}` : job.minAge ? `From ${job.minAge}` : `Up to ${job.maxAge}`}</strong>
              </div>
            )}
            {displayStatus && <div className="detail-row"><span>{t('status')}</span><strong>{formatStatus(displayStatus)}</strong></div>}
          </div>
          <div className="detail-block">
            <h3>About this notice</h3>
            <p>{job.description ? noticeSummary(job.description) : t('noticeGuidance')}</p>
          </div>
          <div className="detail-block">
            <h3>Important dates</h3>
            {job.publishedAt && <div className="detail-row"><span>Posted Date</span><strong>{formatDate(job.publishedAt)}</strong></div>}
            {job.examDate && <div className="detail-row"><span>Exam Date</span><strong>{formatDate(job.examDate)}</strong></div>}
            {importantDateRows.map((x, i) => (
              <div className="detail-row" key={i}>
                <span>{x.label}</span>
                <strong>{isClosingDateLabel(x.label) ? formatDeadlineDate(x.date) : formatDate(x.date)}</strong>
              </div>
            ))}
            {showTrailingLastDate && job.lastDate && (
              <div className="detail-row"><span>Last date to apply</span><strong>{formatDeadlineDate(job.lastDate)}</strong></div>
            )}
          </div>
        </div>
        <div role="tabpanel" id="detail-panel-1" aria-labelledby="detail-tab-1" hidden={tab !== 1}>
          <div className="detail-block">
            <h3>Vacancy &amp; fee breakdown</h3>
            {[...(job.vacancyBreakdown || []), ...(job.fees || [])].length
              ? [...(job.vacancyBreakdown || []), ...(job.fees || [])].map((x, i) => (
                <div className="detail-row" key={i}><span>{x.label}</span><strong>{x.value}</strong></div>
              ))
              : <p>{job.vacancies != null && job.vacancies > 0 ? `${job.vacancies.toLocaleString('en-IN')} total vacancies. ` : ''}Refer to the official notification for details.</p>}
          </div>
        </div>
        <div role="tabpanel" id="detail-panel-2" aria-labelledby="detail-tab-2" hidden={tab !== 2}>
          <div className="detail-block">
            <h3>Selection process</h3>
            {job.selectionProcess?.length ? <ol>{job.selectionProcess.map(x => <li key={x}>{x}</li>)}</ol> : <p>Refer to the official notification.</p>}
          </div>
          {job.examCenters?.length ? (
            <div className="detail-block">
              <h3>Exam centres</h3>
              <p>{job.examCenters.join(', ')}</p>
            </div>
          ) : null}
          {job.sourcePortal && <p className="muted">Source: {job.sourcePortal}</p>}
        </div>
        {!hasDirectApplyLink && (
          <p className="muted detail-apply-note">
            Official application link unavailable — check the official site or notice source below.
          </p>
        )}
        <div className="modal-actions detail-modal__actions">
          <button className="secondary-button" onClick={() => onOpenRoadmap?.(job)}>Syllabus, PYQs &amp; Roadmap</button>
          <button className="secondary-button" disabled={!previous} onClick={previous}>Previous</button>
          <button className="secondary-button" disabled={!next} onClick={next}>Next</button>
          {modalLinks.map(({ kind, href, label }) => (
            <a key={`${kind}:${href}`} className={kind === 'Apply' ? 'primary-button' : 'secondary-button'} href={href} target="_blank" rel="noreferrer">
              <span>{label}</span>
              <ExternalLink size={16} />
            </a>
          ))}
        </div>
      </motion.section>
    </div>
  )
}

export default JobDetailModal
