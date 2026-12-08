import type { Job } from '../types'
import { isSafeHttpUrl } from '../data/roadmaps'

const istCalendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  era: 'short',
  month: '2-digit',
  day: '2-digit',
})
export function calendarDay(value: Date | number) {
  if (!Number.isFinite(new Date(Number(value)).getTime())) return NaN
  const parts = istCalendar.formatToParts(value)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value
  if (part('era') !== 'AD') return NaN
  return Date.parse(`${part('year')?.padStart(4, '0')}-${part('month')}-${part('day')}T00:00:00Z`)
}

export function validCalendarDay(value?: string): number {
  const date = typeof value === 'string' ? value.trim() : ''
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(date)
  if (!match || match[1].startsWith('0000-')) return NaN

  const day = Date.parse(match[1] + 'T00:00:00Z')
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return NaN
  // Date-only values and unzoned timestamps are already IST wall dates.
  if (!match[2]) return day

  const instant = Date.parse(date)
  const localDay = calendarDay(instant)
  return localDay >= Date.parse('0001-01-01') && localDay <= Date.parse('9999-12-31') ? localDay : NaN
}

export type CalendarEvent = { label: string; day: number }

const openingLabel = /^(?:application(?: form)? (?:start(?:s|ing)?|open(?:s|ing)?)(?: date)?|(?:start|opening) date(?: for applications?)?|apply online (?:starts?|start date))$/
const deadlineLabel = /^(?:last date(?: (?:to apply(?: online)?|for applications?(?: submission)?))?|application(?: submission)? (?:deadline|last date|end date|closing date)|closing date(?: for applications?)?|apply online last date)$/
const examLabel = /^(?:(?:tier|phase|stage|paper) (?:\d+|i{1,3}|iv|v) )?(?:(?:written |online |preliminary |main |mains )?(?:exam(?:ination)?|test))(?: date)?$/
const milestoneLabel = /^(?:(?:admit card|call letter|hall ticket|result|answer key) (?:release|released|publication|published|declaration|declared|announcement|announced|issuance|issued|availability|available)(?: date)?|(?:interview|document verification|physical test|skill test|fee payment deadline|application correction deadline)(?: date)?)$/

export function extractCalendarDates(job: Job, now = Date.now()): CalendarEvent[] {
  if (job.isSample) return []

  const events = new Map<string, CalendarEvent>()
  const today = calendarDay(now)
  const add = (label: string, value?: string, opening = false) => {
    const day = validCalendarDay(value)
    if (!Number.isFinite(day) || (opening && !(day > today))) return
    // DTEND must be expressible as a four-digit year.
    if (day >= Date.parse('9999-12-31')) return
    events.set(JSON.stringify([label.toLowerCase(), day]), { label, day })
  }

  add('Application deadline', job.lastDate)
  add('Application opens', job.startDate, true)
  add('Exam date', job.examDate)

  for (const { label, date } of job.importantDates ?? []) {
    const normalized = label?.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
    if (!normalized) continue
    if (openingLabel.test(normalized)) add('Application opens', date, true)
    else if (deadlineLabel.test(normalized)) add('Application deadline', date)
    else if (examLabel.test(normalized)) {
      if (validCalendarDay(date) !== validCalendarDay(job.examDate)) {
        add(normalized === 'exam' ? 'Exam date' : label.trim(), date)
      }
    } else if (milestoneLabel.test(normalized)) add(label.trim(), date)
  }

  return [...events.values()].sort((a, b) => a.day - b.day)
}

function escapeText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/[,;]/g, character => '\\' + character)
}

const encoder = new TextEncoder()

function foldLine(line: string) {
  let folded = ''
  let length = 0
  for (const character of line) {
    const bytes = encoder.encode(character).length
    if (length + bytes > 75) {
      folded += '\r\n '
      length = 1
    }
    folded += character
    length += bytes
  }
  return folded
}

const dateValue = (day: number) => new Date(day).toISOString().slice(0, 10).replace(/-/g, '')

export function generateCalendar(job: Job, events: readonly CalendarEvent[], {
  alarm = false, now = Date.now(),
}: { alarm?: boolean; now?: number } = {}): string {
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, '')
  const url = [job.notificationUrl, job.applyUrl, job.officialSiteUrl, job.sourceUrl]
    .map(isSafeHttpUrl).find(Boolean)?.href
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bharat Exam Radar//Notice Reminders//EN']
  for (const { label, day } of events) {
    const date = dateValue(day)
    const uid = encodeURIComponent(JSON.stringify([String(job.id), label.toLowerCase(), date]))
    const summary = escapeText(`${job.title} · ${label}`)
    lines.push('BEGIN:VEVENT', `UID:${uid}@bharat-exam-radar`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date}`, `DTEND;VALUE=DATE:${dateValue(day + 86_400_000)}`,
      `SUMMARY:${summary}`)
    if (url) lines.push(`URL:${url}`)
    if (alarm) lines.push('BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${summary}`, 'END:VALARM')
    lines.push('END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR', ''].map(foldLine).join('\r\n')
}

export function downloadCalendar(content: string, filename = 'exam-reminder.ics'): boolean {
  let url: string | undefined
  let link: HTMLAnchorElement | undefined
  try {
    link = document.createElement('a')
    if (!('download' in link)) return false
    url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }))
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    return true
  } catch {
    return false
  } finally {
    link?.remove()
    // Allow the browser time to read the Blob after dispatching the click.
    const objectUrl = url
    if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
  }
}
