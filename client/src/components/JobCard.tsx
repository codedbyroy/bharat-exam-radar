import { motion, useReducedMotion } from 'framer-motion'
import { ArrowUpRight, Bookmark, CalendarDays, Users } from 'lucide-react'
import type { Job } from '../types'
import { SpotlightCard } from './reactbits/SpotlightCard'

const istCalendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const deadlineFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function calendarDay(value: Date | number) {
  const parts = istCalendar.formatToParts(value)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value
  return Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`)
}

function strictDateOnly(value?: string) {
  if (!value) return null
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  const day = Date.parse(`${trimmed}T00:00:00Z`)
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== trimmed) return null
  return { value: trimmed, day, label: deadlineFormat.format(day) }
}

function strictNoticeDate(value?: string) {
  if (!value) return null
  const trimmed = value.trim()
  const dateOnly = strictDateOnly(trimmed)
  if (dateOnly) return dateOnly
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed) && !strictDateOnly(trimmed.slice(0, 10))) return null
  const timestamp = Date.parse(trimmed)
  if (!Number.isFinite(timestamp)) return null
  return { value: trimmed, day: calendarDay(timestamp), label: deadlineFormat.format(timestamp) }
}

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
    const parsed = strictNoticeDate(entry.date)
    if (parsed) return parsed
  }
  return null
}

type CountdownInfo = {
  days: number
  urgency: 'today' | 'week' | null
  progress?: number
  deadlineLabel: string
}

type ParsedDate = { value: string; day: number; label: string }

type JobTimingResult = {
  label: string
  date?: ParsedDate
  secondaryLabel?: string
  secondaryDate?: ParsedDate
  urgent?: boolean
  countdown?: CountdownInfo
}

function jobTiming(job: Job): JobTimingResult {
  const status = job.status?.trim().toLowerCase().replace(/[\s-]+/g, '_')
  switch (status) {
    case 'result': {
      const release = releaseDateFromImportantDates(job, 'result')
      if (release) return { label: 'Result released', date: release }
      const exam = strictNoticeDate(job.examDate)
      return exam ? { label: 'Result · Exam date', date: exam } : { label: 'Result · Check notice' }
    }
    case 'admit_card': {
      const release = releaseDateFromImportantDates(job, 'admit_card')
      if (release) return { label: 'Admit card date', date: release }
      const exam = strictNoticeDate(job.examDate)
      return exam ? { label: 'Admit card · Exam date', date: exam } : { label: 'Admit card · Check notice' }
    }
    case 'answer_key': {
      const release = releaseDateFromImportantDates(job, 'answer_key')
      if (release) return { label: 'Answer key date', date: release }
      const exam = strictNoticeDate(job.examDate)
      return exam ? { label: 'Answer key · Exam date', date: exam } : { label: 'Answer key · Check notice' }
    }
    case 'syllabus':
      return { label: 'Syllabus · Check notice' }
  }

  const today = calendarDay(new Date())
  const deadline = strictNoticeDate(job.lastDate)
  if (status === 'closed' || status === 'expired') return { label: 'Closed', date: deadline ?? undefined }

  const start = strictNoticeDate(job.startDate)
  if (start && start.day > today) {
    return {
      label: 'Application opens',
      date: start,
      ...(deadline && deadline.day >= start.day ? { secondaryLabel: 'Closes', secondaryDate: deadline } : {}),
    }
  }
  if (status === 'upcoming') {
    return {
      label: 'Application opens · upcoming',
      ...(deadline && deadline.day >= today ? { secondaryLabel: 'Closes', secondaryDate: deadline } : {}),
    }
  }
  if (!deadline) {
    return { label: status === 'closing_soon' ? 'Closing soon · date unverified' : 'Check notice' }
  }

  const days = Math.round((deadline.day - today) / 86_400_000)
  if (days < 0) return { label: 'Closed', date: deadline }

  const weekEnd = istWeekEnd(today)
  const inWeek = deadline.day <= weekEnd
  const urgency = days === 0 ? 'today' : inWeek ? 'week' : null
  const progress = start && start.day <= today && deadline.day > start.day
    ? Math.min(100, Math.max(0, Math.round(((today - start.day) / (deadline.day - start.day)) * 100)))
    : undefined

  return {
    label: days === 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`,
    date: deadline,
    urgent: inWeek,
    countdown: {
      days,
      urgency,
      progress,
      deadlineLabel: deadline.label,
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

type JobCardProps = {
  job: Job
  bookmarked: boolean
  onBookmark: () => void
  onOpen: () => void
  onUrgency?: (window: 'today' | 'week') => void
  eligibilityMatch?: boolean
  matchScore?: number
  independentDetails?: boolean
}

export function JobCard({
  job,
  bookmarked,
  onBookmark,
  onOpen,
  onUrgency,
  eligibilityMatch,
  matchScore,
  independentDetails = false,
}: JobCardProps) {
  const reduced = useReducedMotion()
  const timing = jobTiming(job)
  const hasKnownVacancies = typeof job.vacancies === 'number' && Number.isFinite(job.vacancies) && job.vacancies >= 0
  const knownVacancies = hasKnownVacancies ? job.vacancies! : null
  const bookmarkLabel = bookmarked ? 'Saved' : 'Save'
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

  return (
    <SpotlightCard className="job-card">
      <div className="job-card-head">
        <div>
          <small>{job.category || 'Government job'}</small>
          {(job.isSample || matchScore !== undefined) && (
            <div className="job-tags">
              {job.isSample && <span>Sample</span>}
              {matchScore !== undefined && <span className="match">{matchScore}% profile match</span>}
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
        {job.state && <small>Location: {job.state}</small>}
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
        {knownVacancies !== null ? (
          <div>
            <Users size={15} aria-hidden="true" />
            {knownVacancies === 0
              ? '0 vacancies reported'
              : `${knownVacancies.toLocaleString('en-IN')} ${knownVacancies === 1 ? 'vacancy' : 'vacancies'}`}
          </div>
        ) : independentDetails ? (
          <div><Users size={15} aria-hidden="true" /> Vacancies: Not stated</div>
        ) : null}
        {(independentDetails || knownVacancies === null || knownVacancies === 0) && (
          <div>Eligibility: {jobEligibility(job, eligibilityMatch)}</div>
        )}
      </div>
      <div className="job-footer">
        <button type="button" className="job-link" aria-label={`View notice for ${job.title}`} onClick={onOpen}>
          View notice <ArrowUpRight size={16} aria-hidden="true" />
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
