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

function deadlineFor(lastDate: Job['lastDate'], now = new Date()) {
  // Stored deadlines are calendar dates. Compare both dates at UTC midnight.
  const date = lastDate?.slice(0, 10)
  const due = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(due) || new Date(due).toISOString().slice(0, 10) !== date) return null

  const parts = istCalendar.formatToParts(now)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value
  const today = Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`)
  const days = (due - today) / 86_400_000
  const urgency = days < 0 ? 'closed'
    : days === 0 ? 'closes today'
    : `closes in ${days} ${days === 1 ? 'day' : 'days'}`
  return { date, label: deadlineFormat.format(due), urgency, soon: days >= 0 && days <= 7 }
}

type JobCardProps = {
  job: Job
  bookmarked: boolean
  onBookmark: () => void
  onOpen: () => void
  eligibilityMatch?: boolean
  matchScore?: number
}

export function JobCard({ job, bookmarked, onBookmark, onOpen, eligibilityMatch, matchScore }: JobCardProps) {
  const reduced = useReducedMotion()
  const deadline = deadlineFor(job.lastDate)
  const vacancies = job.vacancies ?? 0
  let eligibility = job.qualification?.join(', ') || 'Check notice'
  if (eligibilityMatch) eligibility = 'Matches your preferences'
  if (matchScore !== undefined) eligibility = `${matchScore}% match`

  return (
    <SpotlightCard className="job-card">
      <div>
        <small>{job.category || 'Government job'}</small>
        {job.isSample && <div className="job-tags"><span>Sample</span></div>}
        <h3>{job.title}</h3>
      </div>
      <div className="job-org">
        <span>{job.organization || 'Government organisation'}</span>
        {job.state && <small>Location: {job.state}</small>}
      </div>
      <p className={`deadline${deadline?.soon ? ' urgent' : ''}`}>
        <CalendarDays size={15} aria-hidden="true" />
        <span>
          Last date: {deadline
            ? <><time dateTime={deadline.date}>{deadline.label}</time> · {deadline.urgency}</>
            : 'Check notice'}
        </span>
      </p>
      <div className="job-details">
        {vacancies > 0
          ? <div><Users size={15} aria-hidden="true" /> {vacancies.toLocaleString('en-IN')} {vacancies === 1 ? 'vacancy' : 'vacancies'}</div>
          : <div>Eligibility: {eligibility}</div>}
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
          aria-label={`Save ${job.title}`}
          aria-pressed={bookmarked}
          onClick={onBookmark}
        >
          <Bookmark size={19} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
          Save
        </motion.button>
      </div>
    </SpotlightCard>
  )
}
