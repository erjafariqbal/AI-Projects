import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Plus } from 'lucide-react'
import Background from './Background'
import Board from './Board'
import {
  applyCalendarRules,
  deletionsForJob,
  hasUpcomingEvent,
  removeUpcomingEvents,
} from './calendar'
import * as db from './db'
import FollowUpDialog from './FollowUpDialog'
import GooglePanel from './GooglePanel'
import InterviewDialog from './InterviewDialog'
import JobForm from './JobForm'
import LoginPage from './LoginPage'
import ReportPage from './ReportPage'
import SummaryStrip from './SummaryStrip'
import Toolbar from './Toolbar'
import { disconnectGoogle, prepareGoogle, useGoogle } from './google'
import { withInterview } from './interviews'
import { applyStatusChange, buildHistoryEntry, isValidJob, isValidResume, todayStr } from './jobUtils'
import { isLoggedIn, logIn, logOut } from './session'
import { useNow, useTrackerData } from './store'
import { NEEDS_DETAILS } from './telegram'
import { useTelegram } from './useTelegram'
import { useCalendarSync } from './useCalendarSync'
import { ConfirmDialog } from './ui'

export default function App() {
  const data = useTrackerData()
  const now = useNow()
  const google = useGoogle()
  const calendar = useCalendarSync(data)
  const telegram = useTelegram(data)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('newest')
  const [editing, setEditing] = useState(null) // null = closed, {} = new job, job = edit
  const [interviewJobId, setInterviewJobId] = useState(null)
  const [followUpJobId, setFollowUpJobId] = useState(null)
  const [googleOpen, setGoogleOpen] = useState(false)
  const [alert, setAlert] = useState(null)
  const [loggedIn, setLoggedIn] = useState(isLoggedIn)

  // §20: only the session flag changes. Jobs, resumes and settings are never touched here.
  const handleLogin = useCallback(withGoogle => {
    logIn(withGoogle)
    setLoggedIn(true)
  }, [])

  function signOut() {
    logOut()
    disconnectGoogle() // revokes the in-memory token
    setEditing(null)
    setInterviewJobId(null)
    setFollowUpJobId(null)
    setGoogleOpen(false)
    setLoggedIn(false)
  }

  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const theme = data.settings.theme ?? (prefersDark ? 'dark' : 'light')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const resumesById = useMemo(
    () => Object.fromEntries(data.resumes.map(r => [r.id, r])),
    [data.resumes],
  )

  const visibleJobs = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.jobs
      .filter(j => !q || j.company.toLowerCase().includes(q) || j.role.toLowerCase().includes(q))
      .sort((a, b) =>
        sort === 'newest'
          ? b.dateApplied.localeCompare(a.dateApplied)
          : a.dateApplied.localeCompare(b.dateApplied),
      )
  }, [data.jobs, query, sort])

  const jobById = id => data.jobs.find(j => j.id === id)
  const interviewJob = jobById(interviewJobId)
  const followUpJob = jobById(followUpJobId)

  const queueDeletes = async deletes => {
    if (deletes.length) {
      await data.updateSetting('pendingEventDeletes', list => [...(list ?? []), ...deletes])
    }
  }

  // Every change to a job goes through the calendar rules, then Google Calendar catches up.
  async function saveWithCalendar(previous, next) {
    const { job, deletes } = applyCalendarRules(previous, next)
    await queueDeletes(deletes)
    await data.saveJob(job)
    calendar.sync()
    const onHold = j => j?.status === 'interview' && j.interviewStage === 'On Hold'
    if (onHold(job) && !onHold(previous) && hasUpcomingEvent(job)) askToRemoveEvents(job)
  }

  function askToRemoveEvents(held) {
    setAlert({
      title: 'Remove the upcoming interview from your calendar?',
      message: `“${held.company}” is now On Hold.`,
      actions: [
        { label: 'No', bold: true },
        {
          label: 'Yes',
          destructive: true,
          onClick: async () => {
            const latest = await db.getJob(held.id)
            if (!latest) return
            const { job, deletes } = removeUpcomingEvents(latest)
            await queueDeletes(deletes)
            await data.saveJob(job)
            calendar.sync()
          },
        },
      ],
    })
  }

  async function deleteWithCalendar(job) {
    await queueDeletes(deletionsForJob(job))
    await data.deleteJob(job.id)
    calendar.sync()
  }

  // Remembered only when the switch could actually be used.
  const rememberCalendarChoice = interview => {
    if (interview && google.status === 'connected') {
      data.setSetting('lastAddToCalendar', interview.addToCalendar)
    }
  }

  async function saveFromForm(values) {
    const fields = {
      company: values.company,
      role: values.role,
      linkedinUrl: values.linkedinUrl,
      followUpLink: values.followUpLink,
      followUpSince: values.followUpSince,
      resumeId: values.resumeId,
      dateApplied: values.dateApplied,
      salary: values.salary,
      notes: values.notes,
    }
    const existing = editing?.id ? jobById(editing.id) : null
    let job
    if (existing) {
      job = { ...applyStatusChange(existing, values.status, values.interviewStage), ...fields }
      // A Telegram card keeps its "Needs details" badge until both fields hold real text.
      if (existing.needsDetails) job.needsDetails = [job.company, job.role].includes(NEEDS_DETAILS)
    } else {
      // The first history entry uses the date applied, so back-dated jobs report correctly.
      const at = new Date(`${values.dateApplied}T00:00:00`).toISOString()
      job = {
        id: crypto.randomUUID(),
        ...fields,
        status: values.status,
        interviewStage: values.interviewStage,
        history: [buildHistoryEntry(values.status, values.interviewStage, at)],
      }
    }
    if (values.interview !== undefined) job = withInterview(job, job.interviewStage, values.interview)
    setEditing(null)
    await saveWithCalendar(existing, job)
    rememberCalendarChoice(values.interview)
  }

  function moveJob(job, status, stage) {
    const updated = applyStatusChange(job, status, stage)
    if (updated !== job) saveWithCalendar(job, updated)
  }

  function confirmDelete(job) {
    setAlert({
      title: `Delete “${job.company}”?`,
      message: `“${job.role}” will be removed from your board. This can’t be undone.`,
      actions: [
        { label: 'Cancel', bold: true },
        { label: 'Delete', destructive: true, onClick: () => deleteWithCalendar(job) },
      ],
    })
  }

  async function saveInterview(job, interview) {
    setInterviewJobId(null)
    await saveWithCalendar(job, withInterview(job, job.interviewStage, interview))
    rememberCalendarChoice(interview)
  }

  function addFollowUpComment(job, entry) {
    data.saveJob({ ...job, followUpLog: [entry, ...(job.followUpLog ?? [])] })
  }

  function confirmDeleteResume(resume) {
    setAlert({
      title: `Delete “${resume.name}”?`,
      message: 'Remove it from this app only, or from Google Drive too?',
      actions: [
        { label: 'Remove from app only', destructive: true, onClick: () => data.deleteResume(resume.id) },
        { label: 'Remove from Drive too (needs Google)', destructive: true, disabled: true },
        { label: 'Cancel', bold: true },
      ],
    })
  }

  function exportJson() {
    const payload = { app: 'job-tracker', version: 2, exportedAt: new Date().toISOString(), jobs: data.jobs, resumes: data.resumes }
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    const link = Object.assign(document.createElement('a'), {
      href: url,
      download: `job-tracker-${todayStr()}.json`,
    })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function importJson(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    let jobs
    let resumes
    try {
      const parsed = JSON.parse(await file.text())
      jobs = Array.isArray(parsed) ? parsed : parsed.jobs
      resumes = Array.isArray(parsed?.resumes) ? parsed.resumes : undefined
      if (!Array.isArray(jobs) || !jobs.every(isValidJob) || (resumes && !resumes.every(isValidResume))) {
        throw new Error('invalid')
      }
    } catch {
      setAlert({
        title: 'Can’t import this file',
        message: 'It isn’t a valid Job Tracker export.',
        actions: [{ label: 'OK', bold: true }],
      })
      return
    }
    setAlert({
      title: 'Replace your jobs?',
      message: `Your ${data.jobs.length} current jobs will be replaced with ${jobs.length} imported jobs.`,
      actions: [
        { label: 'Cancel', bold: true },
        { label: 'Replace', destructive: true, onClick: () => data.replaceAll(jobs, resumes) },
      ],
    })
  }

  const cardProps = {
    resumesById,
    now,
    onEdit: job => setEditing(job),
    onDelete: confirmDelete,
    onStageChange: (job, stage) => moveJob(job, 'interview', stage),
    onOpenInterview: job => setInterviewJobId(job.id),
    onOpenFollowUp: job => setFollowUpJobId(job.id),
    onResync: calendar.reconnect,
    syncing: calendar.syncing,
  }

  const board = (
    <div className="app">
      <Toolbar
        query={query}
        onQuery={setQuery}
        sort={sort}
        onSort={setSort}
        theme={theme}
        onToggleTheme={dark => data.setSetting('theme', dark ? 'dark' : 'light')}
        onImport={importJson}
        onExport={exportJson}
        onOpenGoogle={() => setGoogleOpen(true)}
        onAddJob={() => setEditing({})}
        onSignOut={signOut}
      />
      <SummaryStrip jobs={data.jobs} now={now} />
      <CalendarNotice calendar={calendar} pending={data.settings.pendingEventDeletes} />
      {data.error ? (
        <p className="load-message">
          Your jobs couldn’t be loaded from this browser’s storage. Close other Job Tracker tabs and refresh.
        </p>
      ) : data.loaded ? (
        <Board
          jobs={visibleJobs}
          cardProps={cardProps}
          onMove={moveJob}
          showAllStages={data.settings.showAllStages}
          onShowAllStages={show => data.setSetting('showAllStages', show)}
        />
      ) : (
        <p className="load-message">Loading…</p>
      )}
      <button type="button" className="fab" onClick={() => setEditing({})} aria-label="Add job">
        <Plus size={26} />
      </button>
    </div>
  )

  return (
    <>
      <Background />
      <Routes>
        <Route
          path="/login"
          element={loggedIn ? <Navigate to="/" replace /> : <LoginPage onLogin={handleLogin} />}
        />
        <Route path="/" element={loggedIn ? board : <Navigate to="/login" replace />} />
        <Route
          path="/report"
          element={
            loggedIn ? (
              <ReportPage jobs={data.jobs} resumes={data.resumes} now={now} />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {editing && (
        <JobForm
          job={editing.id ? (jobById(editing.id) ?? editing) : null}
          resumes={data.resumes}
          settings={data.settings}
          onSaveResume={data.saveResume}
          onDriveFolder={id => data.setSetting('driveFolderId', id)}
          onSave={saveFromForm}
          onCancel={() => setEditing(null)}
        />
      )}
      {interviewJob && (
        <InterviewDialog
          job={interviewJob}
          settings={data.settings}
          syncing={calendar.syncing}
          onResync={calendar.reconnect}
          onSave={interview => saveInterview(interviewJob, interview)}
          onRemove={() => saveInterview(interviewJob, null)}
          onClose={() => setInterviewJobId(null)}
        />
      )}
      {followUpJob && (
        <FollowUpDialog
          job={followUpJob}
          now={now}
          onAddComment={entry => addFollowUpComment(followUpJob, entry)}
          onClose={() => setFollowUpJobId(null)}
        />
      )}
      {googleOpen && (
        <GooglePanel
          settings={data.settings}
          onSaveResume={data.saveResume}
          onDriveFolder={id => data.setSetting('driveFolderId', id)}
          resumes={data.resumes}
          jobs={data.jobs}
          onRenameResume={(resume, name) => data.saveResume({ ...resume, name })}
          onDeleteResume={confirmDeleteResume}
          telegram={telegram}
          onClose={() => setGoogleOpen(false)}
        />
      )}
      {alert && <ConfirmDialog {...alert} onClose={() => setAlert(null)} />}
    </>
  )
}

// Visible whenever Google Calendar couldn't be updated and no card can say so.
function CalendarNotice({ calendar, pending }) {
  const waiting = calendar.syncing ? 0 : (pending?.length ?? 0)
  useEffect(() => {
    if (waiting) prepareGoogle()
  }, [waiting])
  if (!calendar.error && !waiting) return null
  return (
    <div className="calendar-notice glass" role="alert">
      <span>
        {waiting > 0 &&
          `${waiting} interview ${waiting === 1 ? 'event is' : 'events are'} still to be removed from Google Calendar. `}
        {calendar.error}
      </span>
      <button type="button" className="glass-btn small" onClick={calendar.reconnect}>
        Reconnect
      </button>
    </div>
  )
}
