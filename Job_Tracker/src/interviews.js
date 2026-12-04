// Optional interview dates. Uses only the built-in Intl and Date APIs.

export const DURATIONS = [15, 30, 45, 60, 90, 120]
export const DEFAULT_DURATION = 30

export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export const stageHasDate = stage => stage !== 'On Hold'

export function timeZoneOptions() {
  const zones =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  const local = localTimeZone()
  return zones.includes(local) ? zones : [local, ...zones]
}

// Calendar date and clock time of a moment, as seen in timeZone.
function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = type => Number(parts.find(p => p.type === type).value)
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  }
}

// Minutes the zone's clock is ahead of UTC at that moment.
function offsetMinutes(date, timeZone) {
  const p = zonedParts(date, timeZone)
  const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((seen - Math.floor(date.getTime() / 1000) * 1000) / 60000)
}

// True when two zones show the same clock time (e.g. Asia/Kolkata and Asia/Calcutta).
export const sameClock = (date, a, b) => offsetMinutes(date, a) === offsetMinutes(date, b)

// Turns a date (YYYY-MM-DD) and time (HH:mm) in timeZone into an exact moment.
export function zonedToDate(dateStr, timeStr, timeZone) {
  if (!dateStr || !timeStr || !timeZone) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  const wallAsUtc = Date.UTC(y, m - 1, d, hh, mm)
  if (Number.isNaN(wallAsUtc)) return null
  let ms = wallAsUtc - offsetMinutes(new Date(wallAsUtc), timeZone) * 60000
  ms = wallAsUtc - offsetMinutes(new Date(ms), timeZone) * 60000 // second pass handles daylight-saving changes
  return new Date(ms)
}

// The date (YYYY-MM-DD) and time (HH:mm) of a moment, as seen in timeZone.
function dateToZoned(date, timeZone) {
  const p = zonedParts(date, timeZone)
  const pad = n => String(n).padStart(2, '0')
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` }
}

// The next :00 or :30 after now on the computer's clock.
function nextHalfHour(now = new Date()) {
  const d = new Date(now)
  d.setSeconds(0, 0)
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60)
  return d
}

export const interviewFor = (job, stage) => (job?.interviews ?? []).find(i => i.stage === stage)

// Form values for an existing interview, or empty date + next half hour for a new one.
export function fieldsFromInterview(interview) {
  if (!interview) {
    const timeZone = localTimeZone()
    return {
      date: '',
      time: dateToZoned(nextHalfHour(), timeZone).time,
      timeZone,
      durationMins: DEFAULT_DURATION,
    }
  }
  const { date, time } = dateToZoned(new Date(interview.startTime), interview.timeZone)
  return {
    date,
    time,
    timeZone: interview.timeZone,
    durationMins: interview.durationMins ?? DEFAULT_DURATION,
  }
}

export const interviewFieldsChanged = (a, b) =>
  a.date !== b.date || a.time !== b.time || a.timeZone !== b.timeZone

export function interviewError(fields) {
  const start = zonedToDate(fields.date, fields.time, fields.timeZone)
  if (!start || Number.isNaN(start.getTime())) return 'Pick a date and time'
  if (start.getTime() <= Date.now()) return 'Pick a future date and time'
  return null
}

export function buildInterview(stage, fields, addToCalendar = false) {
  return {
    stage,
    startTime: zonedToDate(fields.date, fields.time, fields.timeZone).toISOString(),
    timeZone: fields.timeZone,
    durationMins: Number(fields.durationMins) || DEFAULT_DURATION,
    addToCalendar: Boolean(addToCalendar),
    synced: false, // set by Google Calendar sync
    calendarEventId: null,
  }
}

// Sets (or with null, removes) the interview for one stage. Other stages are kept.
export function withInterview(job, stage, interview) {
  const others = (job.interviews ?? []).filter(i => i.stage !== stage)
  return { ...job, interviews: interview ? [...others, interview] : others }
}

// A short zone name such as IST or EST. Some locales only know "GMT+5:30", so try a few.
function zoneName(date, timeZone) {
  let fallback
  for (const locale of ['en-US', 'en-IN', 'en-GB']) {
    const name = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' })
      .formatToParts(date)
      .find(p => p.type === 'timeZoneName')?.value
    if (!name) continue
    fallback ??= name
    if (!/^(GMT|UTC)[+-]/.test(name)) return name
  }
  return fallback ?? timeZone
}

const zoneLabels = new Map()

// Picker label, e.g. "Asia/Kolkata (IST)".
export function timeZoneLabel(timeZone) {
  if (!zoneLabels.has(timeZone)) {
    zoneLabels.set(timeZone, `${timeZone.replace(/_/g, ' ')} (${zoneName(new Date(), timeZone)})`)
  }
  return zoneLabels.get(timeZone)
}

// "in 2 days" counts calendar days in the interview's time zone; same day uses hours/minutes.
function relativeTime(start, now, timeZone) {
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const dayNumber = date => {
    const p = zonedParts(date, timeZone)
    return Date.UTC(p.year, p.month - 1, p.day) / 86400000
  }
  const days = dayNumber(start) - dayNumber(new Date(now))
  if (days !== 0) return rtf.format(days, 'day')
  const minutes = Math.round((start.getTime() - now) / 60000)
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')
  return rtf.format(Math.round(minutes / 60), 'hour')
}

export const formatDayIn = (date, timeZone) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(
    date,
  )

export const formatTimeIn = (date, timeZone) =>
  `${new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date)} ${zoneName(
    date,
    timeZone,
  )}`

// e.g. "Fri 5 Dec · 3:00 PM IST · in 2 days"
export function formatInterview(interview, now = Date.now()) {
  const start = new Date(interview.startTime)
  return `${formatDayIn(start, interview.timeZone)} · ${formatTimeIn(start, interview.timeZone)} · ${relativeTime(
    start,
    now,
    interview.timeZone,
  )}`
}

// What the card's interview box shows.
export function interviewSummary(interview, now = Date.now()) {
  const start = new Date(interview.startTime)
  const local = localTimeZone()
  return {
    day: formatDayIn(start, interview.timeZone),
    time: formatTimeIn(start, interview.timeZone),
    localTime: sameClock(start, interview.timeZone, local) ? null : formatTimeIn(start, local),
    relative: relativeTime(start, now, interview.timeZone),
    past: start.getTime() < now,
    calendar: interview.synced ? 'synced' : interview.addToCalendar ? 'not-synced' : 'off',
  }
}

// "That is 4:30 PM IST in your time zone" when the interview's zone differs from the computer's.
export function localTimeNote(fields) {
  const start = zonedToDate(fields.date, fields.time, fields.timeZone)
  if (!start || Number.isNaN(start.getTime())) return null
  const local = localTimeZone()
  if (sameClock(start, fields.timeZone, local)) return null
  const otherDay = formatDayIn(start, local) !== formatDayIn(start, fields.timeZone)
  return `That is ${formatTimeIn(start, local)}${otherDay ? ` on ${formatDayIn(start, local)}` : ''} in your time zone`
}

// ---- .ics calendar file (RFC 5545) ----

const icsDate = date => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

const icsText = value =>
  String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')

// Lines over 75 bytes continue on the next line, which starts with a space.
function foldLine(line) {
  const encoder = new TextEncoder()
  const out = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const size = encoder.encode(ch).length
    const limit = out.length === 0 ? 75 : 74
    if (bytes + size > limit) {
      out.push(current)
      current = ''
      bytes = 0
    }
    current += ch
    bytes += size
  }
  out.push(current)
  return out.join('\r\n ')
}

// Title and description used by both the .ics file and the Google Calendar event.
export function interviewText(job, interview) {
  const summary = `Interview: ${job.company} – ${job.role} (${interview.stage})`
  const description = [
    `Role: ${job.role}`,
    `Stage: ${interview.stage}`,
    job.linkedinUrl && `Job posting: ${job.linkedinUrl}`,
    job.followUpLink && `Conversation: ${job.followUpLink}`,
  ]
    .filter(Boolean)
    .join('\n')
  return { summary, description }
}

export function buildIcs(job, interview) {
  const start = new Date(interview.startTime)
  const end = new Date(start.getTime() + interview.durationMins * 60000)
  const { summary, description } = interviewText(job, interview)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Job Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${job.id}-${interview.stage.replace(/\s+/g, '-')}@job-tracker`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(description)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(summary)}`,
    'TRIGGER:-PT30M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return `${lines.map(foldLine).join('\r\n')}\r\n`
}

export function downloadIcs(job, interview) {
  const blob = new Blob([buildIcs(job, interview)], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const name = `Interview_${job.company}_${interview.stage}`.replace(/[^\w-]+/g, '_')
  const link = Object.assign(document.createElement('a'), { href: url, download: `${name}.ics` })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
