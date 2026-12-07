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

function noticeDate(value?: string) {
  const date = value?.slice(0, 10)
  const day = Date.parse(date + 'T00:00:00Z')
  const timestamp = Date.parse(value ?? '')
  if (!Number.isFinite(timestamp) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return null
  return { value, day: calendarDay(timestamp), label: deadlineFormat.format(timestamp) }
}

function jobTiming(job: Job) {
  const status = job.status?.trim().toLowerCase().replace(/[\s-]+/g, '_')
  switch (status) {
    case 'result': {
      const published = noticeDate(job.publishedAt)
      if (published) return { label: 'Result posted', date: published }
      const exam = noticeDate(job.examDate)
      return exam ? { label: 'Result · Exam date', date: exam } : { label: 'Result · Check notice' }
    }
    case 'admit_card': {
      const exam = noticeDate(job.examDate)
      if (exam) return { label: 'Admit card · Exam date', date: exam }
      const published = noticeDate(job.publishedAt)
      return published ? { label: 'Admit card posted', date: published } : { label: 'Admit card · Check notice' }
    }
    case 'answer_key':
      return { label: 'Answer key' }
    case 'syllabus':
      return { label: 'Syllabus' }
  }

  const today = calendarDay(new Date())
  const deadline = noticeDate(job.lastDate?.slice(0, 10))
  if (status === 'closed' || status === 'expired') return { label: 'Closed', date: deadline }
  if (status === 'closing_soon' && !deadline) return { label: 'Closing soon · date unverified' }

  const start = noticeDate(job.startDate)
  if (start && start.day > today) return { label: 'Application opens', date: start }
  if (status === 'upcoming') return { label: 'Application opens · upcoming' }
  if (!deadline) return { label: 'Check notice' }

  // Stored deadlines are calendar dates. Compare both dates at UTC midnight.
  const days = (deadline.day - today) / 86_400_000
  const label = days < 0 ? 'Closed'
    : days === 0 ? 'Closes today'
    : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`
  return { label, date: deadline, urgent: days >= 0 && days <= 7 }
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
  eligibilityMatch?: boolean
  matchScore?: number
}

export function JobCard({ job, bookmarked, onBookmark, onOpen, eligibilityMatch, matchScore }: JobCardProps) {
  const reduced = useReducedMotion()
  const timing = jobTiming(job)
  const vacancies = job.vacancies ?? 0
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
      <p className={`deadline${timing.urgent ? ' urgent' : ''}`}>
        <CalendarDays size={15} aria-hidden="true" />
        <span>
          {timing.label}
          {timing.date && <> · <time dateTime={timing.date.value}>{timing.date.label}</time></>}
        </span>
      </p>
      <div className="job-details">
        {vacancies > 0
          ? <div><Users size={15} aria-hidden="true" /> {vacancies.toLocaleString('en-IN')} {vacancies === 1 ? 'vacancy' : 'vacancies'}</div>
          : <div>Eligibility: {jobEligibility(job, eligibilityMatch)}</div>}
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
