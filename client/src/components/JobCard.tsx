import { motion, useReducedMotion } from 'framer-motion'
import { useState } from 'react'
import { ArrowUpRight, Bookmark, CalendarDays } from 'lucide-react'
import type { Job } from '../types'
import { SpotlightCard } from './reactbits/SpotlightCard'

import { calendarDay, downloadCalendar, extractCalendarDates, generateCalendar, validCalendarDay } from '../utils/calendarExport'
export { validCalendarDay } from '../utils/calendarExport'

const deadlineFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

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
  if (status === 'closed' || status === 'expired' || (deadline && deadline.day < today)) {
    return { label: 'Closed', date: deadline }
  }
  if (start && start.day > today) return { label: 'Application opens', date: start }
  if (status === 'upcoming') return { label: 'Upcoming · opening date unverified' }
  if (!deadline) return { label: status === 'closing_soon' ? 'Closing soon · date unverified' : 'Check notice' }

  const days = (deadline.day - today) / dayMs
  const label = days === 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`
  const urgency = days === 0 ? 'today' : deadline.day <= endOfCalendarWeek(today) ? 'week' : undefined
  return { label, date: deadline, countdown: true, urgency } as const
}

function eligibilityFacts(job: Job) {
  const qualification = job.qualification?.map(item => item.trim()).filter(Boolean).join(', ')
  const minAge = job.minAge ?? 0
  const maxAge = job.maxAge ?? 0
  let age = job.ageLimit?.trim()
  if (!age) {
    if (minAge > 0 && maxAge > 0) age = `Age ${minAge}–${maxAge}`
    else if (minAge > 0) age = `Minimum age ${minAge}`
    else if (maxAge > 0) age = `Maximum age ${maxAge}`
  }
  return { qualification, age }
}

export function CalendarReminder({ job, now, className }: { job: Job; now?: number; className: string }) {
  const [attempt, setAttempt] = useState<{ job: Job; content: string; started: boolean }>()
  const events = extractCalendarDates(job, now)
  const disabledReason = events.length ? undefined : 'No verified date to schedule'
  const fallback = attempt?.job === job && !disabledReason ? attempt : undefined

  return (
    <div>
      <button type="button" className={className} disabled={!!disabledReason} title={disabledReason}
        aria-label={disabledReason ? `Remind (.ics) · ${disabledReason}` : undefined}
        onClick={() => {
          const content = generateCalendar(job, events, { alarm: true, now })
          setAttempt({ job, content, started: downloadCalendar(content) })
        }}>
        Remind (.ics)
      </button>
      {fallback && (
        <details open={fallback.started ? undefined : true}>
          <summary>{fallback.started ? 'Download missing?' : 'Download unavailable'}</summary>
          <label>
            Copy this calendar text into a file named exam-reminder.ics, then import it in your calendar.
            <textarea readOnly value={fallback.content} rows={4} style={{ width: '100%' }}
              onFocus={event => event.currentTarget.select()} />
          </label>
        </details>
      )}
    </div>
  )
}

type JobCardProps = {
  job: Job
  bookmarked: boolean
  onBookmark: () => void
  onOpen: () => void
  onUrgency?: (urgency: 'today' | 'week') => void
  eligibilityMatch?: boolean
  matchScore?: number | null
  compactFacts?: boolean
}

export function JobCard(props: JobCardProps) {
  const { job, bookmarked, onBookmark, onOpen, onUrgency, eligibilityMatch, matchScore,
    // The live feed supplies matchScore even when there is no score for a notice.
    compactFacts = Object.hasOwn(props, 'matchScore'),
  } = props
  const reduced = useReducedMotion()
  const timing = jobTiming(job, calendarDay(new Date()))
  const published = strictDateOnly(job.publishedAt)
  const vacancies = job.vacancies
  const { qualification, age } = eligibilityFacts(job)
  const vacancyFact = vacancies != null && vacancies > 0
    ? `${vacancies.toLocaleString('en-IN')} ${vacancies === 1 ? 'vacancy' : 'vacancies'}`
    : vacancies === 0 ? '0 vacancies reported' : undefined
  const facts = [vacancyFact, qualification, age].filter(Boolean).join(' · ')
  const legacyEligibility = [eligibilityMatch && 'Matches your preferences',
    [qualification, age].filter(Boolean).join(' · ') || 'Check notice'].filter(Boolean).join(' · ')
  const bookmarkLabel = bookmarked ? 'Saved' : 'Save'

  return (
    <SpotlightCard className="job-card">
      <header>
        <div className="job-org">
          <span>{job.organization || 'Government organisation'}</span>
          <small>
            {job.category || 'Government job'}
            {job.state && ` · Location: ${job.state}`}
            {published && <> · Published <time dateTime={published.value}>{published.label}</time></>}
          </small>
        </div>
        {(job.isSample || matchScore != null || (compactFacts && eligibilityMatch)) && (
          <div className="job-tags">
            {job.isSample && <span>Sample</span>}
            {matchScore != null && <span className="match">{matchScore}% profile match</span>}
            {matchScore == null && compactFacts && eligibilityMatch && <span className="match">Matches your preferences</span>}
          </div>
        )}
      </header>
      {timing.countdown ? (
        <button type="button" className={`deadline countdown-chip${timing.urgency ? ' urgent' : ''}`}
          aria-label={`${timing.label} · ${timing.date.label}`}
          onClick={() => timing.urgency && onUrgency ? onUrgency(timing.urgency) : onOpen()}>
          <CalendarDays size={15} aria-hidden="true" />
          <span>{timing.label} · <time dateTime={timing.date.value}>{timing.date.label}</time></span>
        </button>
      ) : (
        <p className="deadline countdown-chip">
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {timing.label}
            {timing.date && <> · <time dateTime={timing.date.value}>{timing.date.label}</time></>}
          </span>
        </p>
      )}
      <h3>{job.title}</h3>
      <div className="job-details">
        {compactFacts ? facts || 'Check notice' : `${vacancyFact || 'Vacancies: Not stated'} · Eligibility: ${legacyEligibility}`}
      </div>
      <div className="job-footer" style={{ flexWrap: 'wrap' }}>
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
        <CalendarReminder job={job} className="job-link" />
        <button type="button" className="job-link" aria-label={`Open notice for ${job.title}`} onClick={onOpen}>
          Open <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </div>
    </SpotlightCard>
  )
}
