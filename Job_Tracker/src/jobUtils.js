import { STATUSES } from './constants'

// Today's date as YYYY-MM-DD in the user's local time zone.
export function todayStr() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function daysSince(dateStr) {
  const days = Math.floor((Date.now() - new Date(`${dateStr}T00:00:00`).getTime()) / 86400000)
  if (days <= 0) return 'today'
  if (days === 1) return '1 day ago'
  return `${days} days ago`
}

export function buildHistoryEntry(status, stage, at = new Date().toISOString()) {
  return status === 'interview' ? { status, stage, at } : { status, at }
}

// Moves a job to a status (and interview stage) and logs it in the history.
// Returns the same object when nothing changed, so callers can skip saving.
export function applyStatusChange(job, status, stage) {
  const nextStage = status === 'interview' ? stage || 'Scheduled' : job.interviewStage
  const changed =
    status !== job.status || (status === 'interview' && nextStage !== job.interviewStage)
  if (!changed) return job
  const at = new Date().toISOString()
  const next = {
    ...job,
    status,
    interviewStage: nextStage,
    history: [...job.history, buildHistoryEntry(status, nextStage, at)],
  }
  // Moving to Rejected closes an open follow-up. Its comments stay in the log.
  if (status === 'rejected' && job.status !== 'rejected' && job.followUpLink) {
    next.followUpLog = [
      { status: 'Closed', comment: 'Follow-up closed automatically (moved to Rejected)', at },
      ...(job.followUpLog ?? []),
    ]
  }
  return next
}

export const isApplied = job => job.history.some(h => h.status !== 'wishlist')

export const reachedInterviewOrOffer = job =>
  job.history.some(h => h.status === 'interview' || h.status === 'offer')

const optionalArray = value => value === undefined || Array.isArray(value)

export function isValidJob(j) {
  return (
    Boolean(j) &&
    typeof j.id === 'string' &&
    typeof j.company === 'string' &&
    typeof j.role === 'string' &&
    typeof j.dateApplied === 'string' &&
    STATUSES.some(s => s.id === j.status) &&
    Array.isArray(j.history) &&
    optionalArray(j.interviews) &&
    optionalArray(j.followUpLog)
  )
}

export const isValidResume = r => Boolean(r) && typeof r.id === 'string' && typeof r.name === 'string'
