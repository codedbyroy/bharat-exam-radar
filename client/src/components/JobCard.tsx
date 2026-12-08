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
  return Date.parse(`${part('year')?.padStart(4, '0')}-${part('month')}-${part('day')}T00:00:00Z`)
}

export function validCalendarDay(value?: string): number {
  const date = value?.trim() ?? ''
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(date)
  if (!match || match[1].startsWith('0000-')) return NaN

  const day = Date.parse(match[1] + 'T00:00:00Z')
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return NaN
  if (date.length === 10) return day

  const instant = Date.parse(match[2] ? date : date + '+05:30')
  return Number.isFinite(instant) ? calendarDay(instant) : NaN
}
const dayMs = 86_400_000

export function endOfCalendarWeek(today: number) {
  return today + (7 - new Date(today).getUTCDay()) % 7 * dayMs
}

function strictDateOnly(value?: string) {
  const day = validCalendarDay(value)
  return Number.isFinite(day)
    ? { day, value: new Date(day).toISOString().slice(0, 10), label: deadlineFormat.format(day) }
    : null
}

function jobTiming(job: Job, today: number) {
  const status = job.status?.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const notice = status === 'result' ? 'Result'
    : status === 'admit_card' ? 'Admit card'
    : status === 'answer_key' ? 'Answer key' : null
  if (notice) {
    const subject = notice.toLowerCase()
    const action = notice === 'Result'
      ? '(?:release|released|publication|published|declaration|declared|announcement|announced)'
      : '(?:release|released|publication|published|issuance|issued|availability|available)'
    const releaseLabel = new RegExp(
      `^(?:${subject} ${action}|${action} of ${subject})(?: date)?$`,
    )
    for (const event of job.importantDates ?? []) {
      const label = event.label.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
      if (!releaseLabel.test(label)) continue
      const date = strictDateOnly(event.date)
      if (date) return { label: `${notice} · Release date`, date }
    }
    const exam = strictDateOnly(job.examDate)
    return exam ? { label: `${notice} · Exam date`, date: exam } : { label: `${notice} · Check notice` }
  }
  if (status === 'syllabus') return { label: 'Syllabus' }

  const deadline = strictDateOnly(job.lastDate)
  const start = strictDateOnly(job.startDate)
  if (status === 'upcoming' || (start && start.day > today)) {
    const opening = start ? { label: 'Application opens', date: start }
      : { label: 'Application opens · upcoming' }
    return deadline ? { label: 'Closes', date: deadline, opening } : opening
  }
  if (status === 'closed' || status === 'expired') return { label: 'Closed', date: deadline }
  if (!deadline) return { label: status === 'closing_soon' ? 'Closing soon · date unverified' : 'Check notice' }

  const days = (deadline.day - today) / dayMs
  if (days < 0) return { label: 'Closed', date: deadline }

  const label = days === 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`
  const urgency = days === 0 ? 'today' : deadline.day <= endOfCalendarWeek(today) ? 'week' : undefined
  const progress = start && start.day <= today && deadline.day > start.day
    ? (today - start.day) / (deadline.day - start.day) * 100
    : undefined
  return { label, date: deadline, countdown: true, urgency, progress } as const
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
  onUrgency?: (urgency: 'today' | 'week') => void
  eligibilityMatch?: boolean
  matchScore?: number | null
}

export function JobCard({ job, bookmarked, onBookmark, onOpen, onUrgency, eligibilityMatch, matchScore }: JobCardProps) {
  const reduced = useReducedMotion()
  const timing = jobTiming(job, calendarDay(new Date()))
  const published = strictDateOnly(job.publishedAt)
  const vacancies = job.vacancies
  const bookmarkLabel = bookmarked ? 'Saved' : 'Save'

  return (
    <SpotlightCard className="job-card">
      <div>
        <small>{job.category || 'Government job'}</small>
        {(job.isSample || matchScore != null) && (
          <div className="job-tags">
            {job.isSample && <span>Sample</span>}
            {matchScore != null && <span className="match">{matchScore}% profile match</span>}
          </div>
        )}
        <h3>{job.title}</h3>
      </div>
      <div className="job-org">
        <span>{job.organization || 'Government organisation'}</span>
        {published && <small>Published <time dateTime={published.value}>{published.label}</time></small>}
        {job.state && <small>Location: {job.state}</small>}
      </div>
      {timing.opening && (
        <p className="deadline">
          {timing.opening.label}
          {timing.opening.date && <> · <time dateTime={timing.opening.date.value}>{timing.opening.date.label}</time></>}
        </p>
      )}
      {timing.countdown ? (
        <button type="button" className={`deadline countdown-chip${timing.urgency ? ' urgent' : ''}`}
          aria-label={`${timing.label} · ${timing.date.label}`}
          onClick={() => timing.urgency && onUrgency ? onUrgency(timing.urgency) : onOpen()}>
          <CalendarDays size={15} aria-hidden="true" />
          <span>{timing.label} · <time dateTime={timing.date.value}>{timing.date.label}</time></span>
        </button>
      ) : (
        <p className="deadline">
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {timing.label}
            {timing.date && <>{timing.label === 'Closes' ? ' ' : ' · '}<time dateTime={timing.date.value}>{timing.date.label}</time></>}
          </span>
        </p>
      )}
      {timing.progress !== undefined && (
        <div className="countdown-track" role="progressbar" aria-label="Application window elapsed"
          aria-valuenow={Math.round(timing.progress)}>
          <div className="countdown-fill" style={{ width: `${timing.progress}%` }} />
        </div>
      )}
      <div className="job-details">
        {vacancies != null && vacancies > 0
          ? <div><Users size={15} aria-hidden="true" /> {vacancies.toLocaleString('en-IN')} {vacancies === 1 ? 'vacancy' : 'vacancies'}</div>
          : <div>{vacancies === 0 ? '0 vacancies reported' : 'Vacancies: Not stated'}</div>}
        <div>Eligibility: {jobEligibility(job, eligibilityMatch)}</div>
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
