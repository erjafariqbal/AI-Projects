import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createCalendar,
  deleteEvent,
  eventBody,
  eventSignature,
  insertEvent,
  isGone,
  needsSync,
  newEventId,
  patchEvent,
} from './calendar'
import * as db from './db'
import { calendarReady, requestCalendarAccess, useGoogle } from './google'
import { interviewFor } from './interviews'

const mapInterview = (stage, change) => job => ({
  ...job,
  interviews: (job.interviews ?? []).map(i => (i.stage === stage ? change(i, job) : i)),
})

const stopsEverything = error => error.status === 401 || error.status === 0

// Keeps Google Calendar in step with saved jobs. Work runs one step at a time, so an
// event is never created twice. Anything that fails stays queued until the next retry.
export function useCalendarSync({ loaded, patchJob, setSetting, updateSetting }) {
  const google = useGoogle()
  const [state, setState] = useState({ syncing: false, error: '' })
  const running = useRef(false)
  const again = useRef(false)

  const ensureCalendar = useCallback(async () => {
    const saved = await db.getSetting('calendarId')
    if (saved) return saved
    const id = await createCalendar()
    await setSetting('calendarId', id)
    return id
  }, [setSetting])

  const syncInterview = useCallback(
    async (jobId, stage) => {
      const job = await db.getJob(jobId)
      const interview = interviewFor(job, stage)
      if (!interview || !needsSync(job, interview)) return
      const body = eventBody(job, interview)
      const signature = eventSignature(job, interview)
      let calendarId = await ensureCalendar()
      let eventId = interview.calendarEventId
      let event = null

      if (eventId && (interview.calendarId ?? calendarId) === calendarId) {
        try {
          event = await patchEvent(calendarId, eventId, body)
        } catch (error) {
          if (!isGone(error)) throw error
        }
      }
      if (!event) {
        eventId = newEventId()
        // Saved before sending, so a lost reply can't leave a duplicate or unknown event.
        const remember = () =>
          patchJob(jobId, mapInterview(stage, i => ({ ...i, calendarEventId: eventId, calendarId })))
        await remember()
        try {
          event = await insertEvent(calendarId, eventId, body)
        } catch (error) {
          if (!isGone(error)) throw error
          await setSetting('calendarId', null) // the calendar was deleted in Google
          calendarId = await ensureCalendar()
          await remember()
          event = await insertEvent(calendarId, eventId, body)
        }
      }

      await patchJob(
        jobId,
        mapInterview(stage, (i, latest) => {
          if (i.calendarEventId && i.calendarEventId !== eventId) return i
          if (!i.addToCalendar) return i
          const current = eventSignature(latest, i) === signature
          if (!current) again.current = true
          return {
            ...i,
            calendarEventId: eventId,
            calendarId,
            htmlLink: event.htmlLink,
            synced: current,
            syncedAs: signature,
            syncError: '',
          }
        }),
      )
    },
    [ensureCalendar, patchJob, setSetting],
  )

  const syncOnce = useCallback(async () => {
    let failure = ''
    const queued = (await db.getSetting('pendingEventDeletes')) ?? []
    for (const item of queued) {
      try {
        await deleteEvent(item.calendarId, item.eventId)
        await updateSetting('pendingEventDeletes', list =>
          (list ?? []).filter(x => x.eventId !== item.eventId),
        )
      } catch (error) {
        failure = `Couldn’t remove an event: ${error.message}`
        if (stopsEverything(error)) return failure
      }
    }
    for (const job of await db.getAllJobs()) {
      for (const interview of job.interviews ?? []) {
        if (!needsSync(job, interview)) continue
        try {
          await syncInterview(job.id, interview.stage)
        } catch (error) {
          failure = `Couldn’t add “${job.company}” to Google Calendar: ${error.message}`
          await patchJob(
            job.id,
            mapInterview(interview.stage, i => ({ ...i, synced: false, syncError: error.message })),
          )
          if (stopsEverything(error)) return failure
        }
      }
    }
    return failure
  }, [patchJob, syncInterview, updateSetting])

  const sync = useCallback(async () => {
    if (!calendarReady()) return
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    setState(s => ({ ...s, syncing: true }))
    let error = ''
    try {
      do {
        again.current = false
        error = await syncOnce()
      } while (again.current && !error && calendarReady())
    } catch (unexpected) {
      error = unexpected.message
    }
    running.current = false
    setState({ syncing: false, error })
  }, [syncOnce])

  // Catch up as soon as Calendar becomes available.
  const ready = loaded && google.status === 'connected' && google.calendar
  useEffect(() => {
    if (ready) sync()
  }, [ready, sync])

  // The "Reconnect" action: sign in or ask for permission if needed, then retry.
  const reconnect = useCallback(async () => {
    if (calendarReady()) return sync()
    const result = await requestCalendarAccess() // opens the pop-up straight from the click
    setState(s => ({ ...s, error: result.error }))
  }, [sync])

  return { ...state, sync, reconnect }
}
