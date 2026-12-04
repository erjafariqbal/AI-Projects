// Local-calendar date helpers. Weeks start on Monday.

export const DAY_MS = 86400000

const pad = n => String(n).padStart(2, '0')

export const toIsoDay = date =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const parseDay = isoDay => new Date(`${isoDay}T00:00:00`)

export function startOfDay(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

export function addDays(date, days) {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

export function startOfWeek(date) {
  const d = startOfDay(date)
  return addDays(d, -((d.getDay() + 6) % 7))
}

// Whole calendar days between two moments (ignores time of day and daylight-saving shifts).
export const daysBetween = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS)

export const RANGE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'thisWeek', label: 'This Week' },
  { id: 'lastWeek', label: 'Last Week' },
  { id: 'last7', label: 'Last 7 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'last30', label: 'Last 30 Days' },
  { id: 'custom', label: 'Custom Range' },
]

// Returns { from, to } as local midnights; both days are included.
export function rangeFor(preset, now = new Date(), custom = {}) {
  const today = startOfDay(now)
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday': {
      const day = addDays(today, -1)
      return { from: day, to: day }
    }
    case 'thisWeek': {
      const from = startOfWeek(today)
      return { from, to: addDays(from, 6) }
    }
    case 'lastWeek': {
      const from = addDays(startOfWeek(today), -7)
      return { from, to: addDays(from, 6) }
    }
    case 'last7':
      return { from: addDays(today, -6), to: today }
    case 'thisMonth':
      return {
        from: new Date(today.getFullYear(), today.getMonth(), 1),
        to: new Date(today.getFullYear(), today.getMonth() + 1, 0),
      }
    case 'lastMonth':
      return {
        from: new Date(today.getFullYear(), today.getMonth() - 1, 1),
        to: new Date(today.getFullYear(), today.getMonth(), 0),
      }
    case 'custom': {
      const from = custom.from ? parseDay(custom.from) : today
      const to = custom.to ? parseDay(custom.to) : today
      return from <= to ? { from, to } : { from: to, to: from }
    }
    case 'last30':
    default:
      return { from: addDays(today, -29), to: today }
  }
}

export const inRange = (date, { from, to }) => date >= from && date < addDays(to, 1)

const withWeekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const withoutWeekday = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

// "Mon 23 Nov"
export const formatDay = date => withWeekday.format(date)

// "Mon 30 Nov – Sun 6 Dec 2026", or "4 Nov – 3 Dec 2026" without weekdays.
export function formatRange({ from, to }, { weekday = true } = {}) {
  const fmt = weekday ? withWeekday : withoutWeekday
  const year = to.getFullYear()
  if (from.getTime() === to.getTime()) return `${fmt.format(from)} ${year}`
  const fromYear = from.getFullYear() !== year ? ` ${from.getFullYear()}` : ''
  return `${fmt.format(from)}${fromYear} – ${fmt.format(to)} ${year}`
}
