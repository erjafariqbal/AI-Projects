import { useState } from 'react'
import { CheckCircle2, Download, Globe, Trash2, X } from 'lucide-react'
import { isUpcoming } from './calendar'
import InterviewFields, { CalendarSwitchRow, useCalendarChoice } from './InterviewFields'
import {
  buildInterview,
  downloadIcs,
  fieldsFromInterview,
  formatDayIn,
  formatTimeIn,
  interviewError,
  interviewFor,
  localTimeNote,
} from './interviews'
import { Modal } from './ui'

export default function InterviewDialog({ job, settings, syncing, onSave, onRemove, onClose, onResync }) {
  const stage = job.interviewStage
  const existing = interviewFor(job, stage)
  const [fields, setFields] = useState(() => fieldsFromInterview(existing))
  const [addToCalendar, setAddToCalendar] = useCalendarChoice(existing, settings)
  const error = interviewError(fields)
  const note = localTimeNote(fields)
  const earlier = (job.interviews ?? [])
    .filter(i => i.stage !== stage)
    .sort((a, b) => a.startTime.localeCompare(b.startTime))

  return (
    <Modal onClose={onClose} labelledBy="interview-title" className="interview-dialog">
      <div className="panel-head">
        <div>
          <h2 id="interview-title">Interview · {job.company}</h2>
          <p className="muted">
            {job.role} · {stage}
          </p>
        </div>
        <button type="button" className="icon-btn close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      <InterviewFields value={fields} onChange={setFields} />

      {note && (
        <p className="note">
          <Globe size={14} aria-hidden="true" /> {note}
        </p>
      )}
      {fields.date && error && <small className="error">{error}</small>}

      <div className="ios-group">
        <CalendarSwitchRow id="iv-gcal" checked={addToCalendar} onChange={setAddToCalendar} />
        {existing?.synced && existing.htmlLink && (
          <a className="ios-row ok-row" href={existing.htmlLink} target="_blank" rel="noreferrer">
            <CheckCircle2 size={15} aria-hidden="true" /> In Google Calendar · Open event
          </a>
        )}
        {existing?.addToCalendar && !existing.synced && isUpcoming(existing) && (
          <div className="ios-row warn-row">
            <span className="grow">
              {syncing ? 'Adding to Google Calendar…' : 'Not synced'}
              {!syncing && existing.syncError && <small>{existing.syncError}</small>}
            </span>
            {!syncing && (
              <button type="button" className="glass-btn small" onClick={onResync}>
                Reconnect
              </button>
            )}
          </div>
        )}
      </div>

      {earlier.length > 0 && (
        <section className="dialog-section">
          <h3 className="section-title">Earlier rounds</h3>
          <ul className="rounds">
            {earlier.map(i => {
              const start = new Date(i.startTime)
              return (
                <li key={i.stage}>
                  <strong>{i.stage}</strong>
                  <span className="muted">
                    {formatDayIn(start, i.timeZone)} · {formatTimeIn(start, i.timeZone)}
                  </span>
                </li>
              )
            })}
          </ul>
          <small className="muted">Kept in this job’s history.</small>
        </section>
      )}

      <div className="actions">
        {existing && (
          <button type="button" className="glass-btn danger-text push-left" onClick={onRemove}>
            <Trash2 size={14} aria-hidden="true" /> Remove date
          </button>
        )}
        <button
          type="button"
          className="glass-btn"
          disabled={Boolean(error)}
          onClick={() => downloadIcs(job, buildInterview(stage, fields))}
        >
          <Download size={15} aria-hidden="true" /> Download .ics
        </button>
        <button
          type="button"
          className="primary"
          disabled={Boolean(error)}
          onClick={() => onSave(buildInterview(stage, fields, addToCalendar))}
        >
          Save
        </button>
      </div>
    </Modal>
  )
}
