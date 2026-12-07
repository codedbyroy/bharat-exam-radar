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
})

function calendarDay(value: Date | number) {
  const parts = istCalendar.formatToParts(value)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value
  return Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`)
}

export function validCalendarDay(value?: string): number {
 const date = value?.trim() ?? ''
 const day = date.slice(0, 10)
 if (!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(date) || !Number.isFinite(Date.parse(date))) return NaN
 const timestamp = Date.parse(day + 'T00:00:00Z')
 return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day ? timestamp : NaN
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
    const exam = strictDateOnly(job.examDate)
    return exam ? { label: `${notice} · Exam date`, date: exam } : { label: `${notice} · Check notice` }
  }
  if (status === 'syllabus') return { label: 'Syllabus' }

  const deadline = strictDateOnly(job.lastDate)
  if (status === 'closed' || status === 'expired') return { label: 'Closed', date: deadline }
  if (status === 'closing_soon' && !deadline) return { label: 'Closing soon · date unverified' }

  const start = strictDateOnly(job.startDate)
  const opening = start && start.day > today ? { label: 'Application opens', date: start }
    : !start && status === 'upcoming' ? { label: 'Application opens · upcoming' } : undefined
  if (!deadline) return opening ?? { label: 'Check notice' }

  const days = (deadline.day - today) / dayMs
  if (days < 0) return opening ?? { label: 'Closed', date: deadline }

  const label = days === 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`
  const urgency = days === 0 ? 'today' : deadline.day <= endOfCalendarWeek(today) ? 'week' : undefined
  const progress = start && start.day <= today && deadline.day > start.day
    ? (today - start.day) / (deadline.day - start.day) * 100
    : undefined
  return { label, date: deadline, countdown: true, urgency, progress, opening } as const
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
  matchScore?: number
}

export function JobCard({ job, bookmarked, onBookmark, onOpen, onUrgency, eligibilityMatch, matchScore }: JobCardProps) {
  const reduced = useReducedMotion()
  const timing = jobTiming(job, calendarDay(new Date()))
  const vacancies = job.vacancies
  const bookmarkLabel = bookmarked ? 'Saved' : 'Save'

  return (
    <SpotlightCard className="job-card">
      <div>
        <small>{job.category || 'Government job'}</small>
        {(job.isSample || matchScore !== undefined) && (
          <div className="job-tags">
            {job.isSample && <span>Sample</span>}
            {matchScore !== undefined && <span className="match">{matchScore}% profile match</span>}
          </div>
        )}
        <h3>{job.title}</h3>
      </div>
      <div className="job-org">
        <span>{job.organization || 'Government organisation'}</span>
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
          onClick={() => timing.urgency && onUrgency ? onUrgency(timing.urgency) : onOpen()}>
          <CalendarDays size={15} aria-hidden="true" />
          <span>{timing.label} · <time dateTime={timing.date.value}>{timing.date.label}</time></span>
        </button>
      ) : (
        <p className="deadline">
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {timing.label}
            {timing.date && <> · <time dateTime={timing.date.value}>{timing.date.label}</time></>}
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
