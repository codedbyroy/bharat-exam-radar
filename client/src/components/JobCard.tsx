import { motion, useReducedMotion } from 'framer-motion'
import { ArrowUpRight, Bookmark, CalendarDays } from 'lucide-react'
import type { Job } from '../types'
import { isDeadlinePast, istToday, parseNoticeDate } from './format'
import { SpotlightCard } from './reactbits/SpotlightCard'
import { useI18n } from '../i18n'

function istWeekEnd(todayDay: number) {
  const dow = new Date(todayDay).getUTCDay()
  const mondayOffset = (dow + 6) % 7
  const weekStart = todayDay - mondayOffset * 86_400_000
  return weekStart + 6 * 86_400_000
}

function releaseDateFromImportantDates(job: Job, status: 'result' | 'admit_card' | 'answer_key') {
  const entries = job.importantDates
  if (!Array.isArray(entries) || entries.length === 0) return null
  const excludes = /\b(exam\s*date|last\s*date|closing|apply|start\s*date|objection)\b/i
  const pattern = status === 'result'
    ? /\b(result|score\s*card|merit\s*list|cut\s*off)\b.*\b(date|releas|declar|out|publish)\b|^(result|score\s*card|merit\s*list)(\s+(date|release|declared|out))?$/i
    : status === 'admit_card'
      ? /\b(admit\s*card|hall\s*ticket|call\s*letter|e-?admit)\b.*\b(date|releas|availab|download|out|issue)\b|^(admit\s*card|hall\s*ticket|call\s*letter)(\s+(date|release|out))?$/i
      : /\b(answer\s*key|response\s*sheet)\b.*\b(date|releas|availab|out|publish)\b|^(answer\s*key|response\s*sheet)(\s+(date|release|out))?$/i

  for (const entry of entries) {
    const label = entry?.label?.trim() || ''
    if (!label || excludes.test(label) || !pattern.test(label)) continue
    if (status === 'result' && /\b(admit\s*card|answer\s*key)\b/i.test(label)) continue
    if (status === 'admit_card' && /\b(result|answer\s*key)\b/i.test(label)) continue
    const parsed = parseNoticeDate(entry.date)
    if (parsed) return { value: parsed.raw, day: parsed.dayMs, label: parsed.cardFormatted }
  }
  return null
}

type CountdownInfo = {
  days: number
  urgency: 'today' | 'week' | null
  progress?: number
  deadlineLabel: string
}

type DisplayDate = { value: string; day: number; label: string }

type JobTimingResult = {
  label: string
  date?: DisplayDate
  secondaryLabel?: string
  secondaryDate?: DisplayDate
  urgent?: boolean
  countdown?: CountdownInfo
}

function jobTiming(job: Job, now = Date.now()): JobTimingResult {
  const status = job.status?.trim().toLowerCase().replace(/[\s-]+/g, '_')
  switch (status) {
    case 'result': {
      const release = releaseDateFromImportantDates(job, 'result')
      if (release) return { label: 'Result released', date: release }
      const exam = parseNoticeDate(job.examDate)
      return exam ? { label: 'Result · Exam date', date: { value: exam.raw, day: exam.dayMs, label: exam.cardFormatted } } : { label: 'Result · Check notice' }
    }
    case 'admit_card': {
      const release = releaseDateFromImportantDates(job, 'admit_card')
      if (release) return { label: 'Admit card date', date: release }
      const exam = parseNoticeDate(job.examDate)
      return exam ? { label: 'Admit card · Exam date', date: { value: exam.raw, day: exam.dayMs, label: exam.cardFormatted } } : { label: 'Admit card · Check notice' }
    }
    case 'answer_key': {
      const release = releaseDateFromImportantDates(job, 'answer_key')
      if (release) return { label: 'Answer key date', date: release }
      const exam = parseNoticeDate(job.examDate)
      return exam ? { label: 'Answer key · Exam date', date: { value: exam.raw, day: exam.dayMs, label: exam.cardFormatted } } : { label: 'Answer key · Check notice' }
    }
    case 'syllabus':
      return { label: 'Syllabus · Check notice' }
  }

  const today = Date.parse(`${istToday(now)}T00:00:00Z`)
  const deadline = parseNoticeDate(job.lastDate)
  if (status === 'closed' || status === 'expired') {
    return { label: 'Closed', date: deadline ? { value: deadline.raw, day: deadline.dayMs, label: deadline.cardFormatted } : undefined }
  }

  const start = parseNoticeDate(job.startDate)
  const startInFuture = start ? (start.hasTime ? now < start.timestampMs : start.dayMs > today) : false
  if (start && startInFuture) {
    return {
      label: 'Application opens',
      date: { value: start.raw, day: start.dayMs, label: start.cardFormatted },
      ...(deadline && deadline.cutoffMs >= start.timestampMs
        ? { secondaryLabel: 'Closes', secondaryDate: { value: deadline.raw, day: deadline.dayMs, label: deadline.cardDeadline } }
        : {}),
    }
  }
  if (status === 'upcoming' && !start) {
    return {
      label: 'Application opens · upcoming',
      ...(deadline && !isDeadlinePast(deadline, now)
        ? { secondaryLabel: 'Closes', secondaryDate: { value: deadline.raw, day: deadline.dayMs, label: deadline.cardDeadline } }
        : {}),
    }
  }
  if (!deadline) {
    return { label: status === 'closing_soon' ? 'Closing soon · date unverified' : 'Check notice' }
  }

  if (isDeadlinePast(deadline, now)) {
    return { label: 'Closed', date: { value: deadline.raw, day: deadline.dayMs, label: deadline.cardFormatted } }
  }

  const days = Math.round((deadline.dayMs - today) / 86_400_000)
  const weekEnd = istWeekEnd(today)
  const inWeek = deadline.dayMs <= weekEnd
  const urgency = days === 0 ? 'today' : inWeek ? 'week' : null
  const progress = start && !startInFuture && deadline.dayMs > start.dayMs
    ? Math.min(100, Math.max(0, Math.round(((today - start.dayMs) / (deadline.dayMs - start.dayMs)) * 100)))
    : undefined

  return {
    label: days === 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`,
    date: { value: deadline.raw, day: deadline.dayMs, label: deadline.cardDeadline },
    urgent: inWeek,
    countdown: {
      days,
      urgency,
      progress,
      deadlineLabel: deadline.cardDeadline,
    },
  }
}

function jobEligibility(job: Job, eligibilityMatch?: boolean) {
  const qualification = job.qualification?.map(item => item.trim()).filter(Boolean).join(', ')
  const minAge = job.minAge ?? 0
  const maxAge = job.maxAge ?? 0
  let age = job.ageLimit?.trim()
  if (!age) {
    if (minAge > 0 && maxAge > 0) age = `Age ${minAge}–${maxAge}`
    else if (minAge > 0) age = `Minimum age ${minAge}`
    else if (maxAge > 0) age = `Maximum age ${maxAge}`
  }
  const details = [qualification, age].filter(Boolean).join(' · ') || 'Check notice'
  return eligibilityMatch ? `Matches your preferences · ${details}` : details
}

function relaxedAgeNote(job: Job): string | null {
  if (!job.ageRelaxation) return null
  const parts: string[] = []
  if (job.ageRelaxation.scSt) parts.push(`SC/ST +${job.ageRelaxation.scSt}`)
  if (job.ageRelaxation.obc) parts.push(`OBC +${job.ageRelaxation.obc}`)
  if (job.ageRelaxation.exServicemen) parts.push(`Ex-servicemen +${job.ageRelaxation.exServicemen}`)
  return parts.length ? `Age relaxes: ${parts.join(', ')}` : null
}

type JobCardProps = {
  job: Job
  bookmarked: boolean
  onBookmark: () => void
  onOpen: () => void
  onUrgency?: (window: 'today' | 'week') => void
  eligibilityMatch?: boolean
  matchScore?: number
  matchNote?: string
  matchInsufficient?: boolean
  now?: number
}

export function JobCard({
  job,
  bookmarked,
  onBookmark,
  onOpen,
  onUrgency,
  eligibilityMatch,
  matchScore,
  matchNote,
  matchInsufficient,
  now = Date.now(),
}: JobCardProps) {
  const reduced = useReducedMotion()
  const { t } = useI18n()
  const timing = jobTiming(job, now)
  const bookmarkLabel = bookmarked ? t('savedTag') : t('save')
  const countdown = timing.countdown

  const handleCountdownClick = () => {
    if (countdown?.urgency && onUrgency) onUrgency(countdown.urgency)
    else onOpen()
  }

  const progressNote = countdown?.progress !== undefined ? `, ${countdown.progress}% of application window elapsed` : ''
  const countdownAriaLabel = countdown
    ? countdown.urgency === 'today'
      ? `Closes today (${countdown.deadlineLabel})${progressNote}. Filter Expiring Today notices`
      : countdown.urgency === 'week'
        ? `Closes in ${countdown.days} ${countdown.days === 1 ? 'day' : 'days'} (${countdown.deadlineLabel})${progressNote}. Filter This Week notices`
        : `Closes in ${countdown.days} days (${countdown.deadlineLabel})${progressNote}. View notice details for ${job.title}`
    : undefined

  const categoryDisplay = job.categories && job.categories.length > 1 ? job.categories.join(' · ') : (job.category || 'Government job')

  return (
    <SpotlightCard className="job-card">
      <div className="job-card-head">
        <div>
          <small>{categoryDisplay}</small>
          {(job.isSample || matchScore !== undefined || matchInsufficient) && (
            <div className="job-tags">
              {job.womenOnly && <span className="women-tag women-only">{t('womenOnlyTag')}</span>}
              {!job.womenOnly && job.womenFriendly && <span className="women-tag women-friendly">{t('womenFriendlyTag')}</span>}
              {job.isSample && <span>Sample</span>}
              {matchInsufficient ? (
                <span className="match match-insufficient" title={matchNote}>
                  Insufficient match data{matchNote ? ` · ${matchNote}` : ''}
                </span>
              ) : matchScore !== undefined ? (
                <span className="match" title={matchNote}>
                  {matchNote ? `${matchScore}% profile match (${matchNote})` : `${matchScore}% profile match`}
                </span>
              ) : null}
            </div>
          )}
        </div>
        {countdown && (
          <div className={`countdown-control${countdown.urgency ? ' urgent' : ''}`}>
            <button
              type="button"
              className={`countdown-chip${countdown.urgency ? ' urgent' : ''}${countdown.progress !== undefined ? ' has-bar' : ''}`}
              aria-label={countdownAriaLabel}
              onClick={handleCountdownClick}
            >
              <span className={`countdown-ring${countdown.progress !== undefined ? ' bounded' : ' unbounded'}`}>
                {countdown.days === 0 ? 'Today' : `${countdown.days}d`}
              </span>
            </button>
            {countdown.progress !== undefined && (
              <span
                className="countdown-track"
                role="progressbar"
                aria-label="Application window elapsed"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={countdown.progress}
                aria-valuetext={`${countdown.progress}% of application window elapsed`}
              >
                <span className="countdown-fill" style={{ width: `${countdown.progress}%` }} />
              </span>
            )}
          </div>
        )}
      </div>
      <h3>{job.title}</h3>
      <div className="job-org">
       <span>{job.organization || 'Government organisation'}</span>
       {job.state && <small> · {job.state}</small>}
      </div>
      <p className={`deadline${timing.urgent ? ' urgent' : ''}`}>
        <CalendarDays size={15} aria-hidden="true" />
        <span>
          {timing.label}
          {timing.date && <> · <time dateTime={timing.date.value}>{timing.date.label}</time></>}
          {timing.secondaryDate && (
            <> · {timing.secondaryLabel} <time dateTime={timing.secondaryDate.value}>{timing.secondaryDate.label}</time></>
          )}
        </span>
      </p>
      <div className="job-details">
       <div>Eligibility: {jobEligibility(job, eligibilityMatch)}</div>
       {relaxedAgeNote(job) && <div className="job-relaxation">{relaxedAgeNote(job)}</div>}
      </div>
      <div className="job-footer">
        <button type="button" className="job-link" aria-label={`${t('viewNotice')} for ${job.title}`} onClick={onOpen}>
          {t('viewNotice')} <ArrowUpRight size={16} aria-hidden="true" />
        </button>
        <motion.button
          type="button"
          whileTap={reduced ? undefined : { scale: 0.8 }}
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className={`bookmark${bookmarked ? ' saved' : ''} job-link`}
          aria-label={(bookmarked ? 'Remove saved ' : 'Save ') + job.title}
          aria-pressed={bookmarked}
          onClick={onBookmark}
        >
          <Bookmark size={19} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
          {bookmarkLabel}
        </motion.button>
      </div>
    </SpotlightCard>
  )
}
