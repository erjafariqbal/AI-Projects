import { useCallback, useEffect, useState } from 'react'
import * as db from './db'

export const DEFAULT_SETTINGS = {
  theme: null, // null = follow the system setting
  useGoogleCalendar: false,
  lastAddToCalendar: false,
  showAllStages: false, // Interview column: also show empty sub-stages
  driveFolderId: null, // Job_Tracker_Resumes
  calendarId: null, // "Job Interviews"
  pendingEventDeletes: [], // calendar events still to be removed
}

const upsert = (list, item) =>
  list.some(x => x.id === item.id) ? list.map(x => (x.id === item.id ? item : x)) : [...list, item]

// All app data, loaded from IndexedDB and saved back on every change.
export function useTrackerData() {
  const [state, setState] = useState({
    loaded: false,
    error: null,
    jobs: [],
    resumes: [],
    settings: DEFAULT_SETTINGS,
  })

  useEffect(() => {
    let cancelled = false
    Promise.all([db.getAllJobs(), db.getAllResumes(), db.getAllSettings()])
      .then(([jobs, resumes, saved]) => {
        if (!cancelled) {
          setState({ loaded: true, error: null, jobs, resumes, settings: { ...DEFAULT_SETTINGS, ...saved } })
        }
      })
      .catch(error => {
        if (!cancelled) setState(s => ({ ...s, loaded: true, error }))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const saveJob = useCallback(async job => {
    await db.putJob(job)
    setState(s => ({ ...s, jobs: upsert(s.jobs, job) }))
  }, [])

  const addJobs = useCallback(async jobs => {
    await db.putJobs(jobs)
    setState(s => ({ ...s, jobs: jobs.reduce(upsert, s.jobs) }))
  }, [])

  const deleteJob = useCallback(async id => {
    await db.removeJob(id)
    setState(s => ({ ...s, jobs: s.jobs.filter(j => j.id !== id) }))
  }, [])

  const saveResume = useCallback(async resume => {
    await db.putResume(resume)
    setState(s => ({ ...s, resumes: upsert(s.resumes, resume) }))
  }, [])

  const deleteResume = useCallback(async id => {
    await db.removeResume(id)
    setState(s => ({ ...s, resumes: s.resumes.filter(r => r.id !== id) }))
  }, [])

  const replaceAll = useCallback(async (jobs, resumes) => {
    await db.replaceAll(jobs, resumes)
    setState(s => ({ ...s, jobs, resumes: resumes ?? s.resumes }))
  }, [])

  const setSetting = useCallback(async (key, value) => {
    setState(s => ({ ...s, settings: { ...s.settings, [key]: value } }))
    await db.setSetting(key, value)
  }, [])

  const patchJob = useCallback(async (id, change) => {
    const job = await db.updateJob(id, change)
    if (job) setState(s => ({ ...s, jobs: upsert(s.jobs, job) }))
    return job
  }, [])

  const updateSetting = useCallback(async (key, change) => {
    const value = await db.updateSetting(key, change)
    setState(s => ({ ...s, settings: { ...s.settings, [key]: value } }))
  }, [])

  return {
    ...state,
    saveJob,
    addJobs,
    patchJob,
    deleteJob,
    saveResume,
    deleteResume,
    replaceAll,
    setSetting,
    updateSetting,
  }
}

// The current time. Refreshes every minute, when the tab becomes visible again, and just after midnight.
export function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    let midnightTimer
    const scheduleMidnight = () => {
      const next = new Date()
      next.setHours(24, 0, 1, 0)
      midnightTimer = setTimeout(() => {
        refresh()
        scheduleMidnight()
      }, next.getTime() - Date.now())
    }
    scheduleMidnight()
    const minuteTimer = setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(midnightTimer)
      clearInterval(minuteTimer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return now
}
