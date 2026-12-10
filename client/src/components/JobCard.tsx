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
const hindiDeadlineFormat = new Intl.DateTimeFormat('hi-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export type Language = 'en' | 'hi'

export function translate(lang: Language) {
  return (english: string, hindi: string) => lang === 'hi' ? hindi : english
}

const dayMs = 86_400_000

export function endOfCalendarWeek(today: number) {
  return today + (7 - new Date(today).getUTCDay()) % 7 * dayMs
}

function strictDateOnly(value: string | undefined, lang: Language) {
  const day = validCalendarDay(value)
  const format = lang === 'hi' ? hindiDeadlineFormat : deadlineFormat
  return Number.isFinite(day)
    ? { day, value: new Date(day).toISOString().slice(0, 10), label: format.format(day) }
    : null
}

function jobTiming(job: Job, today: number, lang: Language) {
  const T = translate(lang)
  const status = job.status?.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const notice = status === 'result' ? 'Result'
    : status === 'admit_card' ? 'Admit card'
    : status === 'answer_key' ? 'Answer key' : null
  if (notice) {
    const noticeLabel = notice === 'Result' ? T(notice, 'परिणाम')
      : notice === 'Admit card' ? T(notice, 'प्रवेश पत्र') : T(notice, 'उत्तर कुंजी')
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
      const date = strictDateOnly(event.date, lang)
      if (date) return { label: `${noticeLabel} · ${T('Release date', 'जारी होने की तिथि')}`, date }
    }
    const exam = strictDateOnly(job.examDate, lang)
    return exam
      ? { label: `${noticeLabel} · ${T('Exam date', 'परीक्षा की तिथि')}`, date: exam }
      : { label: `${noticeLabel} · ${T('Check notice', 'सूचना देखें')}` }
  }
  if (status === 'syllabus') return { label: T('Syllabus', 'पाठ्यक्रम') }

  const deadline = strictDateOnly(job.lastDate, lang)
  const start = strictDateOnly(job.startDate, lang)
  if (status === 'closed' || status === 'expired' || (deadline && deadline.day < today)) {
    return { label: T('Closed', 'आवेदन बंद'), date: deadline }
  }
  if (start && start.day > today) return { label: T('Application opens', 'आवेदन शुरू'), date: start }
  if (status === 'upcoming') return { label: T('Upcoming · opening date unverified', 'आगामी · आवेदन शुरू होने की तिथि सत्यापित नहीं है') }
  if (!deadline) return { label: status === 'closing_soon'
    ? T('Closing soon · date unverified', 'आवेदन जल्द बंद होंगे · तिथि सत्यापित नहीं है')
    : T('Check notice', 'सूचना देखें') }

  const days = (deadline.day - today) / dayMs
  const label = days === 0 ? T('Closes today', 'आवेदन आज बंद होंगे')
    : T(`Closes in ${days} ${days === 1 ? 'day' : 'days'}`, `आवेदन ${days} दिन में बंद होंगे`)
  const urgency = days === 0 ? 'today' : deadline.day <= endOfCalendarWeek(today) ? 'week' : undefined
  return { label, date: deadline, countdown: true, urgency } as const
}

function eligibilityFacts(job: Job, lang: Language) {
  const T = translate(lang)
  const qualification = job.qualification?.map(item => item.trim()).filter(Boolean).join(', ')
  const minAge = job.minAge ?? 0
  const maxAge = job.maxAge ?? 0
  let age = job.ageLimit?.trim()
  if (!age) {
    if (minAge > 0 && maxAge > 0) age = T(`Age ${minAge}–${maxAge}`, `आयु ${minAge}–${maxAge} वर्ष`)
    else if (minAge > 0) age = T(`Minimum age ${minAge}`, `न्यूनतम आयु ${minAge} वर्ष`)
    else if (maxAge > 0) age = T(`Maximum age ${maxAge}`, `अधिकतम आयु ${maxAge} वर्ष`)
  }
  return { qualification, age }
}

export function CalendarReminder({ job, now, className, lang = 'en' }: { job: Job; now?: number; className: string; lang?: Language }) {
  const T = translate(lang)
  const [attempt, setAttempt] = useState<{ job: Job; content: string; started: boolean }>()
  const events = extractCalendarDates(job, now)
  const disabledReason = events.length ? undefined : T('No verified date to schedule', 'रिमाइंडर के लिए कोई सत्यापित तिथि नहीं है')
  const reminderLabel = T('Remind (.ics)', 'रिमाइंडर (.ics)')
  const fallback = attempt?.job === job && !disabledReason ? attempt : undefined

  return (
    <div>
      <button type="button" className={className} disabled={!!disabledReason} title={disabledReason}
        aria-label={disabledReason ? `${reminderLabel} · ${disabledReason}` : undefined}
        onClick={() => {
          const content = generateCalendar(job, events, { alarm: true, now })
          setAttempt({ job, content, started: downloadCalendar(content) })
        }}>
        {reminderLabel}
      </button>
      {fallback && (
        <details open={fallback.started ? undefined : true}>
          <summary>{fallback.started ? T('Download missing?', 'फ़ाइल डाउनलोड नहीं हुई?') : T('Download unavailable', 'डाउनलोड उपलब्ध नहीं है')}</summary>
          <label>
            {T('Copy this calendar text into a file named exam-reminder.ics, then import it in your calendar.',
              'इस टेक्स्ट को exam-reminder.ics नाम की फ़ाइल में कॉपी करें, फिर उसे अपने कैलेंडर में इंपोर्ट करें।')}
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
  lang?: Language
  bookmarked: boolean
  onBookmark: () => void
  onOpen: () => void
  onUrgency?: (urgency: 'today' | 'week') => void
  eligibilityMatch?: boolean
  matchScore?: number | null
  compactFacts?: boolean
}

export function JobCard(props: JobCardProps) {
  const { job, lang = 'en', bookmarked, onBookmark, onOpen, onUrgency, eligibilityMatch, matchScore,
    // The live feed supplies matchScore even when there is no score for a notice.
    compactFacts = Object.hasOwn(props, 'matchScore'),
  } = props
  const T = translate(lang)
  const reduced = useReducedMotion()
  const timing = jobTiming(job, calendarDay(new Date()), lang)
  const published = strictDateOnly(job.publishedAt, lang)
  const vacancies = job.vacancies
  const { qualification, age } = eligibilityFacts(job, lang)
  const vacancyFact = vacancies != null && vacancies > 0
    ? `${vacancies.toLocaleString('en-IN')} ${T(vacancies === 1 ? 'vacancy' : 'vacancies', 'रिक्त पद')}`
    : vacancies === 0 ? T('0 vacancies reported', '0 रिक्त पद बताए गए') : undefined
  const facts = [vacancyFact, qualification, age].filter(Boolean).join(' · ')
  const preferencesMatch = T('Matches your preferences', 'आपकी प्राथमिकताओं से मेल खाता है')
  const checkNotice = T('Check notice', 'सूचना देखें')
  const legacyEligibility = [eligibilityMatch && preferencesMatch,
    [qualification, age].filter(Boolean).join(' · ') || checkNotice].filter(Boolean).join(' · ')
  const bookmarkLabel = bookmarked ? T('Saved', 'सहेजा गया') : T('Save', 'सहेजें')

  return (
    <SpotlightCard className="job-card">
      <header>
        <div className="job-org">
          <span>{job.organization || T('Government organisation', 'सरकारी संस्था')}</span>
          <small>
            {job.category || T('Government job', 'सरकारी नौकरी')}
            {job.state && ` · ${T('Location', 'स्थान')}: ${job.state}`}
            {published && <> · {T('Published', 'प्रकाशित')} <time dateTime={published.value}>{published.label}</time></>}
          </small>
        </div>
        {(job.isSample || matchScore != null || (compactFacts && eligibilityMatch)) && (
          <div className="job-tags">
            {job.isSample && <span>{T('Sample', 'नमूना')}</span>}
            {matchScore != null && <span className="match">{T(`${matchScore}% profile match`, `प्रोफ़ाइल से ${matchScore}% मेल`)}</span>}
            {matchScore == null && compactFacts && eligibilityMatch && <span className="match">{preferencesMatch}</span>}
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
        {compactFacts ? facts || checkNotice
          : `${vacancyFact || T('Vacancies: Not stated', 'रिक्त पद: उल्लेख नहीं है')} · ${T('Eligibility', 'पात्रता')}: ${legacyEligibility}`}
      </div>
      <div className="job-footer" style={{ flexWrap: 'wrap' }}>
        <motion.button
          type="button"
          whileTap={reduced ? undefined : { scale: 0.8 }}
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className={`bookmark${bookmarked ? ' saved' : ''} job-link`}
          aria-label={bookmarked ? T(`Remove saved ${job.title}`, `${job.title} को सहेजी गई सूची से हटाएँ`)
            : T(`Save ${job.title}`, `${job.title} सहेजें`)}
          aria-pressed={bookmarked}
          onClick={onBookmark}
        >
          <Bookmark size={19} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
          {bookmarkLabel}
        </motion.button>
        <CalendarReminder job={job} className="job-link" lang={lang} />
        <button type="button" className="job-link" aria-label={T(`Open notice for ${job.title}`, `${job.title} की सूचना खोलें`)} onClick={onOpen}>
          {T('Open', 'खोलें')} <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </div>
    </SpotlightCard>
  )
}
