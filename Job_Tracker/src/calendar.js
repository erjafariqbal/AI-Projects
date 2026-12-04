// Interview events in the app's own "Job Interviews" calendar (Calendar API v3, scope calendar.app.created).
import { GoogleError, googleFetch } from './google'
import { interviewFor, interviewText } from './interviews'

const CALENDARS_URL = 'https://www.googleapis.com/calendar/v3/calendars'
const CALENDAR_NAME = 'Job Interviews'

const eventsUrl = calendarId => `${CALENDARS_URL}/${encodeURIComponent(calendarId)}/events`
const eventUrl = (calendarId, eventId) => `${eventsUrl(calendarId)}/${encodeURIComponent(eventId)}`
const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
export const isGone = error =>
  error instanceof GoogleError && (error.status === 404 || error.status === 410)

export async function createCalendar() {
  const calendar = await googleFetch(CALENDARS_URL, json('POST', { summary: CALENDAR_NAME }))
  return calendar.id
}

// Event ids may use 0-9 and a-v; a UUID without dashes fits.
export const newEventId = () => crypto.randomUUID().replaceAll('-', '')

export const insertEvent = (calendarId, eventId, body) =>
  googleFetch(eventsUrl(calendarId), json('POST', { ...body, id: eventId }))

export const patchEvent = (calendarId, eventId, body) =>
  googleFetch(eventUrl(calendarId, eventId), json('PATCH', { ...body, status: 'confirmed' }))

export async function deleteEvent(calendarId, eventId) {
  try {
    await googleFetch(eventUrl(calendarId, eventId), { method: 'DELETE' })
  } catch (error) {
    if (!isGone(error)) throw error // already deleted is fine
  }
}

export function eventBody(job, interview) {
  const start = new Date(interview.startTime)
  const end = new Date(start.getTime() + interview.durationMins * 60000)
  const { summary, description } = interviewText(job, interview)
  return {
    summary,
    description,
    start: { dateTime: start.toISOString(), timeZone: interview.timeZone },
    end: { dateTime: end.toISOString(), timeZone: interview.timeZone },
    reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 30 }] },
  }
}

export const eventSignature = (job, interview) => JSON.stringify(eventBody(job, interview))

export const isUpcoming = (interview, now = Date.now()) =>
  new Date(interview.startTime).getTime() > now

// True when Google Calendar doesn't yet show what the app shows.
export const needsSync = (job, interview) =>
  Boolean(interview.addToCalendar) &&
  job.status !== 'rejected' &&
  isUpcoming(interview) &&
  (!interview.synced || interview.syncedAs !== eventSignature(job, interview))

const deletion = (job, interview) => ({
  eventId: interview.calendarEventId,
  calendarId: interview.calendarId,
  label: `${job.company} · ${interview.stage}`,
})

const detach = interview => ({
  ...interview,
  addToCalendar: false,
  synced: false,
  syncedAs: null,
  syncError: '',
  calendarEventId: null,
  htmlLink: null,
})

// Compares a job before and after a change. Returns the job to save and the events to delete.
export function applyCalendarRules(previous, next) {
  const deletes = []
  const rejected = next.status === 'rejected' && previous?.status !== 'rejected'
  const interviews = (next.interviews ?? []).map(entry => {
    const old = interviewFor(previous, entry.stage)
    let interview = entry
    // An edited date keeps the same calendar event, so it can be updated.
    if (old?.calendarEventId && !interview.calendarEventId) {
      const { calendarEventId, calendarId, htmlLink, syncedAs, synced } = old
      interview = { ...interview, calendarEventId, calendarId, htmlLink, syncedAs, synced }
    }
    const switchedOff = !interview.addToCalendar && interview.calendarEventId
    if (switchedOff || (rejected && isUpcoming(interview))) {
      if (interview.calendarEventId) deletes.push(deletion(next, interview))
      return detach(interview)
    }
    return needsSync(next, interview) ? { ...interview, synced: false } : interview
  })
  // A removed date removes its event.
  for (const old of previous?.interviews ?? []) {
    if (old.calendarEventId && !interviewFor(next, old.stage)) deletes.push(deletion(next, old))
  }
  return { job: next.interviews ? { ...next, interviews } : next, deletes }
}

const upcomingEvents = job =>
  (job.interviews ?? []).filter(i => i.calendarEventId && isUpcoming(i))

export const hasUpcomingEvent = job => upcomingEvents(job).length > 0

export const deletionsForJob = job => upcomingEvents(job).map(i => deletion(job, i))

export function removeUpcomingEvents(job) {
  const deletes = deletionsForJob(job)
  const interviews = (job.interviews ?? []).map(i =>
    i.calendarEventId && isUpcoming(i) ? detach(i) : i,
  )
  return { job: { ...job, interviews }, deletes }
}
