import { useRef, useState } from 'react'
import { INTERVIEW_STAGES, STATUSES } from './constants'
import { followUpSource } from './followUps'
import InterviewFields, { CalendarSwitchRow, useCalendarChoice } from './InterviewFields'
import {
  buildInterview,
  fieldsFromInterview,
  interviewError,
  interviewFieldsChanged,
  interviewFor,
  stageHasDate,
} from './interviews'
import { ResumeUploadButton, ResumeUploadStatus, useResumeUpload } from './ResumeUpload'
import { todayStr } from './jobUtils'
import { Modal, Segmented, SourceIcon } from './ui'

const isUrl = value => {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const STATUS_OPTIONS = STATUSES.map(s => ({ value: s.id, label: s.label }))

function initialValues(job) {
  if (!job) {
    return {
      company: '',
      role: '',
      linkedinUrl: '',
      followUpLink: '',
      followUpSince: '',
      resumeId: '',
      dateApplied: todayStr(),
      salary: '',
      notes: '',
      status: 'applied',
      interviewStage: 'Scheduled',
    }
  }
  return {
    company: job.company,
    role: job.role,
    linkedinUrl: job.linkedinUrl ?? '',
    followUpLink: job.followUpLink ?? '',
    followUpSince: job.followUpSince ?? '',
    resumeId: job.resumeId ?? '',
    dateApplied: job.dateApplied,
    salary: job.salary ?? '',
    notes: job.notes ?? '',
    status: job.status,
    interviewStage: job.interviewStage ?? 'Scheduled',
  }
}

// Add / Edit job as an iOS grouped sheet: Cancel · New Job · Save at the top.
export default function JobForm({ job, resumes, settings, onSaveResume, onDriveFolder, onSave, onCancel }) {
  const [values, setValues] = useState(() => initialValues(job))
  const [errors, setErrors] = useState({})
  // Company and Role messages appear once a field has been left (or already is) empty.
  const [touched, setTouched] = useState(() => ({
    company: Boolean(job) && !job.company?.trim(),
    role: Boolean(job) && !job.role?.trim(),
  }))
  const pointerDown = useRef(false)
  // Interview date fields for the selected stage, and their starting values (to detect edits).
  const [interviewBase, setInterviewBase] = useState(() =>
    fieldsFromInterview(interviewFor(job, values.interviewStage)),
  )
  const [interviewFields, setInterviewFields] = useState(interviewBase)
  const existingInterview = interviewFor(job, values.interviewStage)
  const [addToCalendar, setAddToCalendar, resetCalendarChoice] = useCalendarChoice(
    existingInterview,
    settings,
  )

  const showInterview = values.status === 'interview' && stageHasDate(values.interviewStage)
  const interviewChanged = showInterview && interviewFieldsChanged(interviewFields, interviewBase)
  const interviewProblem =
    interviewChanged && interviewFields.date ? interviewError(interviewFields) : null
  const link = values.followUpLink.trim()
  const source = link ? followUpSource(link) : null

  const set = (key, value) => setValues(v => ({ ...v, [key]: value }))

  const missing = { company: !values.company.trim(), role: !values.role.trim() }
  const incomplete = missing.company || missing.role
  const requiredError = {
    company: touched.company && missing.company ? 'Company is required' : '',
    role: touched.role && missing.role ? 'Role is required' : '',
  }

  // Showing a message moves the rows below, so during a click wait until the click has landed.
  function touch(key) {
    const mark = () => setTouched(t => ({ ...t, [key]: true }))
    if (pointerDown.current) window.addEventListener('pointerup', () => setTimeout(mark), { once: true })
    else mark()
  }

  function blockIncompleteEnter(e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && incomplete) {
      e.preventDefault()
      setTouched({ company: true, role: true })
    }
  }

  const uploader = useResumeUpload({
    folderId: settings.driveFolderId,
    onFolder: onDriveFolder,
    onUploaded: async resume => {
      await onSaveResume(resume)
      set('resumeId', resume.id)
    },
  })

  // Adding a link for the first time starts the day count today.
  const setFollowUpLink = next =>
    setValues(v => ({
      ...v,
      followUpLink: next,
      followUpSince: next.trim() && !v.followUpSince ? todayStr() : v.followUpSince,
    }))

  function changeStage(stage) {
    set('interviewStage', stage)
    const existing = interviewFor(job, stage)
    resetCalendarChoice(existing)
    const base = fieldsFromInterview(existing)
    setInterviewBase(base)
    setInterviewFields(base)
  }

  function submit(e) {
    e.preventDefault()
    if (incomplete) {
      setTouched({ company: true, role: true })
      return
    }
    if (uploader.uploading) return
    const next = {}
    if (values.linkedinUrl.trim() && !isUrl(values.linkedinUrl.trim())) {
      next.linkedinUrl = 'Enter a full link starting with https://'
    }
    if (link && !isUrl(link)) next.followUpLink = 'Enter a full link starting with https://'
    if (link && !values.followUpSince) next.followUpSince = 'Pick the day the follow-up started'
    if (link && values.followUpSince > todayStr()) {
      next.followUpSince = 'Follow-up since can’t be a future date'
    }
    if (!values.dateApplied) next.dateApplied = 'Date applied is required'
    if (interviewProblem) next.interview = interviewProblem
    setErrors(next)
    if (Object.keys(next).length) return

    // undefined = interview date untouched, null = cleared, object = new value for this stage
    let interview
    if (interviewChanged) {
      interview = interviewFields.date
        ? buildInterview(values.interviewStage, interviewFields, addToCalendar)
        : null
    } else if (showInterview && existingInterview) {
      if (addToCalendar !== Boolean(existingInterview.addToCalendar)) {
        interview = { ...existingInterview, addToCalendar, synced: false }
      }
    }

    onSave({
      company: values.company.trim(),
      role: values.role.trim(),
      linkedinUrl: values.linkedinUrl.trim(),
      followUpLink: link,
      followUpSince: link ? values.followUpSince : '',
      resumeId: values.resumeId,
      dateApplied: values.dateApplied,
      salary: values.salary.trim(),
      notes: values.notes.trim(),
      status: values.status,
      interviewStage: values.interviewStage,
      interview,
    })
  }

  return (
    <Modal sheet onClose={onCancel} labelledBy="job-form-title" className="job-sheet">
      <form
        onSubmit={submit}
        onKeyDown={blockIncompleteEnter}
        onPointerDownCapture={() => {
          pointerDown.current = true
          window.addEventListener('pointerup', () => (pointerDown.current = false), { once: true })
        }}
        noValidate
      >
        <div className="sheet-head">
          <button
            type="button"
            className="text-btn"
            onMouseDown={e => e.preventDefault()}
            onClick={onCancel}
          >
            Cancel
          </button>
          <h2 id="job-form-title">{job ? 'Edit Job' : 'New Job'}</h2>
          <button type="submit" className="text-btn strong" disabled={incomplete || uploader.uploading}>
            Save
          </button>
        </div>

        <Group>
          <Row id="jf-company" label="Company" error={requiredError.company}>
            <input
              id="jf-company"
              placeholder="Required"
              required
              aria-invalid={Boolean(requiredError.company)}
              value={values.company}
              onChange={e => set('company', e.target.value)}
              onBlur={() => touch('company')}
              autoFocus
            />
          </Row>
          <Row id="jf-role" label="Role" error={requiredError.role}>
            <input
              id="jf-role"
              placeholder="Required"
              required
              aria-invalid={Boolean(requiredError.role)}
              value={values.role}
              onChange={e => set('role', e.target.value)}
              onBlur={() => touch('role')}
            />
          </Row>
          <Row id="jf-linkedin" label="LinkedIn URL" error={errors.linkedinUrl}>
            <input
              id="jf-linkedin"
              type="url"
              placeholder="https://linkedin.com/jobs/…"
              value={values.linkedinUrl}
              onChange={e => set('linkedinUrl', e.target.value)}
            />
          </Row>
        </Group>

        <Group
          title="Follow-up"
          note="Paste a Gmail, Naukri or LinkedIn conversation link to count how long you’ve been waiting."
        >
          <Row id="jf-followup" label="Follow-up link" error={errors.followUpLink}>
            <input
              id="jf-followup"
              type="url"
              placeholder="Optional"
              value={values.followUpLink}
              onChange={e => setFollowUpLink(e.target.value)}
            />
            {source && (
              <span className="source-chip">
                <SourceIcon source={source} size={12} /> {source}
              </span>
            )}
          </Row>
          {link && (
            <Row id="jf-since" label="Follow-up since" error={errors.followUpSince}>
              <input
                id="jf-since"
                type="date"
                max={todayStr()}
                value={values.followUpSince}
                onChange={e => set('followUpSince', e.target.value)}
              />
            </Row>
          )}
        </Group>

        <Group>
          <Row id="jf-resume" label="Resume used">
            <select id="jf-resume" value={values.resumeId} onChange={e => set('resumeId', e.target.value)}>
              <option value="">None</option>
              {resumes.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <ResumeUploadButton uploader={uploader} label="Upload" />
          </Row>
          <ResumeUploadStatus uploader={uploader} />
          <Row id="jf-applied" label="Date applied" error={errors.dateApplied}>
            <input
              id="jf-applied"
              type="date"
              value={values.dateApplied}
              onChange={e => set('dateApplied', e.target.value)}
            />
          </Row>
          <Row id="jf-salary" label="Salary">
            <input
              id="jf-salary"
              placeholder="e.g. ₹25-30 LPA"
              value={values.salary}
              onChange={e => set('salary', e.target.value)}
            />
          </Row>
        </Group>

        <Group title="Status" note={showInterview ? 'Interview date is optional.' : undefined}>
          <div className="ios-row stack">
            <Segmented
              ariaLabel="Status"
              className="status-seg"
              options={STATUS_OPTIONS}
              value={values.status}
              onChange={v => set('status', v)}
            />
          </div>
          {values.status === 'interview' && (
            <Row id="jf-stage" label="Interview stage">
              <select id="jf-stage" value={values.interviewStage} onChange={e => changeStage(e.target.value)}>
                {INTERVIEW_STAGES.map(stage => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </Row>
          )}
          {showInterview && (
            <InterviewFields
              variant="rows"
              idPrefix="jf-interview"
              value={interviewFields}
              onChange={setInterviewFields}
              dateLabel="Interview date"
              showDuration={false}
            />
          )}
          {showInterview && (
            <CalendarSwitchRow id="jf-gcal" checked={addToCalendar} onChange={setAddToCalendar} />
          )}
          {showInterview && addToCalendar && !interviewFields.date && (
            <p className="row-note">Pick an interview date to add it to Google Calendar.</p>
          )}
          {(interviewProblem || errors.interview) && (
            <p className="row-error" role="alert">
              {interviewProblem || errors.interview}
            </p>
          )}
        </Group>

        <Group title="Notes">
          <div className="ios-row stack">
            <textarea
              aria-label="Notes"
              rows={3}
              placeholder="Recruiter name, referral, etc."
              value={values.notes}
              onChange={e => set('notes', e.target.value)}
            />
          </div>
        </Group>
      </form>
    </Modal>
  )
}

function Group({ title, note, children }) {
  return (
    <section className="ios-section">
      {title && <h3 className="ios-section-title">{title}</h3>}
      <div className="ios-group">{children}</div>
      {note && <p className="ios-note">{note}</p>}
    </section>
  )
}

function Row({ id, label, error, children }) {
  return (
    <>
      <div className="ios-row">
        <label htmlFor={id}>{label}</label>
        {children}
      </div>
      {error && (
        <p className="row-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
