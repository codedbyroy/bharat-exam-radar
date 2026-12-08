const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export interface ParsedNoticeDate {
  raw: string
  hasTime: boolean
  timestampMs: number
  istDayKey: string
  dayMs: number
  cutoffMs: number
  formatted: string
  cardFormatted: string
  formattedDeadline: string
  cardDeadline: string
}

export function istToday(now = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(now))
    const part = (type: string) => parts.find(value => value.type === type)?.value
    const y = part('year')
    const m = part('month')
    const d = part('day')
    if (y && m && d) return `${y}-${m}-${d}`
  } catch {
    // Fallback to fixed +05:30 offset if Intl timezone data is unavailable.
  }
  return new Date(now + 330 * 60000).toISOString().slice(0, 10)
}

function validDateOnlyPrefix(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const day = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === value ? day : NaN
}

function formatCalendarDate(dayMs: number, padDay: boolean): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: padDay ? '2-digit' : 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dayMs)
  } catch {
    const dt = new Date(dayMs)
    const day = dt.getUTCDate()
    const dayText = padDay ? String(day).padStart(2, '0') : String(day)
    return `${dayText} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`
  }
}

function formatIstDateTime(timestampMs: number, padDay: boolean): string {
  try {
    const datePart = new Intl.DateTimeFormat('en-GB', {
      day: padDay ? '2-digit' : 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(timestampMs)
    const timePart = new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }).format(timestampMs)
    return `${datePart}, ${timePart} IST`
  } catch {
    const ist = new Date(timestampMs + 330 * 60000)
    const day = ist.getUTCDate()
    const dayText = padDay ? String(day).padStart(2, '0') : String(day)
    const hours24 = ist.getUTCHours()
    const period = hours24 >= 12 ? 'pm' : 'am'
    const hours12 = hours24 % 12 || 12
    const mins = String(ist.getUTCMinutes()).padStart(2, '0')
    return `${dayText} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${hours12}:${mins} ${period} IST`
  }
}

export function parseNoticeDate(value?: string): ParsedNoticeDate | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null

  const dateOnlyMs = validDateOnlyPrefix(trimmed)
  if (Number.isFinite(dateOnlyMs)) {
    const formatted = formatCalendarDate(dateOnlyMs, true)
    const cardFormatted = formatCalendarDate(dateOnlyMs, false)
    return {
      raw: trimmed,
      hasTime: false,
      timestampMs: dateOnlyMs,
      istDayKey: trimmed,
      dayMs: dateOnlyMs,
      cutoffMs: dateOnlyMs + 86_400_000 - 330 * 60_000,
      formatted,
      cardFormatted,
      formattedDeadline: `${formatted} (time unconfirmed)`,
      cardDeadline: `${cardFormatted} · time unconfirmed`,
    }
  }

  let normalized = trimmed
  const isoMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i.exec(trimmed)
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    if (!Number.isFinite(validDateOnlyPrefix(trimmed.slice(0, 10)))) return null
    if (isoMatch) {
      const tz = isoMatch[3] || '+05:30'
      normalized = `${isoMatch[1]}T${isoMatch[2]}${tz}`
    }
  }

  const parsedMs = Date.parse(normalized)
  if (!Number.isFinite(parsedMs)) return null

  const hasTime = Boolean(isoMatch) || /\d{1,2}:\d{2}/.test(trimmed)
  const istDayKey = istToday(parsedMs)
  const dayMs = Date.parse(`${istDayKey}T00:00:00Z`)
  if (!Number.isFinite(dayMs)) return null

  if (!hasTime) {
    const formatted = formatCalendarDate(dayMs, true)
    const cardFormatted = formatCalendarDate(dayMs, false)
    return {
      raw: trimmed,
      hasTime: false,
      timestampMs: dayMs,
      istDayKey,
      dayMs,
      cutoffMs: dayMs + 86_400_000 - 330 * 60_000,
      formatted,
      cardFormatted,
      formattedDeadline: `${formatted} (time unconfirmed)`,
      cardDeadline: `${cardFormatted} · time unconfirmed`,
    }
  }

  const formatted = formatIstDateTime(parsedMs, true)
  const cardFormatted = formatIstDateTime(parsedMs, false)
  return {
    raw: trimmed,
    hasTime: true,
    timestampMs: parsedMs,
    istDayKey,
    dayMs,
    cutoffMs: parsedMs,
    formatted,
    cardFormatted,
    formattedDeadline: formatted,
    cardDeadline: cardFormatted,
  }
}

export function isDeadlinePast(parsed: ParsedNoticeDate, now = Date.now()): boolean {
  return parsed.hasTime ? now > parsed.cutoffMs : now >= parsed.cutoffMs
}

export function istDateKey(value?: string): string {
  return parseNoticeDate(value)?.istDayKey ?? ''
}

export function formatStatus(value: string): string {
  return value.trim().replace(/[_\s]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
}

export function formatDate(value: string): string {
  return parseNoticeDate(value)?.formatted ?? value
}

export function formatDeadlineDate(value: string): string {
  return parseNoticeDate(value)?.formattedDeadline ?? value
}
