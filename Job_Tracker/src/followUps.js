import { daysBetween, parseDay } from './dates'

export const FOLLOW_UP_STATUSES = [
  'Email sent',
  'Follow-up sent',
  'In discussion',
  'Waiting for reply',
  'Call scheduled',
  'Other',
]

// Gmail, Naukri, LinkedIn or a plain Link, from the conversation URL.
export function followUpSource(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (host === 'mail.google.com') return 'Gmail'
    if (host === 'naukri.com' || host.endsWith('.naukri.com')) return 'Naukri'
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'LinkedIn'
  } catch {
    // not a full URL
  }
  return 'Link'
}

// Badge text and colour for a follow-up that started on sinceIso (YYYY-MM-DD).
export function pendingInfo(sinceIso, now) {
  const days = Math.max(0, daysBetween(parseDay(sinceIso), new Date(now)))
  let label
  if (days === 0) label = 'Today'
  else if (days === 1) label = '1 day'
  else if (days < 7) label = `${days} days`
  else if (days < 14) label = '1 week+'
  else if (days < 30) label = '2 weeks+'
  else label = '1 month+'
  const tone = days <= 2 ? 'grey' : days <= 6 ? 'amber' : days <= 13 ? 'orange' : 'red'
  return { days, label, tone }
}

// Activity, newest first. The oldest entry is the link being added on Follow-up since.
export function followUpTimeline(job) {
  return [
    ...(job.followUpLog ?? []),
    {
      status: 'Link added',
      comment: 'Day count started',
      at: `${job.followUpSince || job.dateApplied}T00:00:00`,
      start: true,
    },
  ]
}
