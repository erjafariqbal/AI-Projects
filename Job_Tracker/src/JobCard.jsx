import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDraggable } from '@dnd-kit/core'
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Pause,
  Pencil,
  Trash2,
} from 'lucide-react'
import { INTERVIEW_STAGES } from './constants'
import { followUpSource, pendingInfo } from './followUps'
import { prepareGoogle } from './google'
import { interviewFor, interviewSummary, stageHasDate } from './interviews'
import { daysSince } from './jobUtils'
import { LinkedInIcon, SourceIcon } from './ui'

// Stops a press on a button or link inside a card from starting a drag.
const stopDrag = e => e.stopPropagation()

export default function JobCard(props) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: props.job.id })
  return (
    <article
      ref={setNodeRef}
      className={`card${isDragging ? ' placeholder' : ''}`}
      {...listeners}
      {...attributes}
    >
      <CardBody {...props} />
    </article>
  )
}

export function CardBody({
  job,
  resumesById,
  now,
  onEdit,
  onDelete,
  onStageChange,
  onOpenInterview,
  onOpenFollowUp,
  onResync,
  syncing,
}) {
  const resume = job.resumeId ? resumesById[job.resumeId] : null
  const resumeFile = resume?.fileName || resume?.name // shown on hover only
  const age = daysSince(job.dateApplied)
  const inInterview = job.status === 'interview'
  const stage = job.interviewStage ?? 'Scheduled'
  const canHaveDate = inInterview && stageHasDate(stage)
  const interview = canHaveDate ? interviewFor(job, stage) : null

  return (
    <>
      <div className="card-top">
        <div className="card-title">
          <h3>{job.company}</h3>
          <p>{job.role}</p>
        </div>
        <div className="card-actions">
          {job.linkedinUrl && (
            <a
              className="icon-btn linkedin"
              href={job.linkedinUrl}
              target="_blank"
              rel="noreferrer"
              onPointerDown={stopDrag}
              aria-label="Open LinkedIn job"
              title="Open LinkedIn job"
            >
              <LinkedInIcon size={15} />
            </a>
          )}
          <button
            type="button"
            className="icon-btn"
            onPointerDown={stopDrag}
            onClick={() => onEdit(job)}
            aria-label="Edit job"
            title="Edit"
          >
            <Pencil size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onPointerDown={stopDrag}
            onClick={() => onDelete(job)}
            aria-label="Delete job"
            title="Delete"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="card-meta">
        {job.needsDetails && (
          <span className="needs-badge" title="Added from Telegram. Edit the card to fill in the missing details.">
            Needs details
          </span>
        )}
        {resume &&
          (resume.webViewLink ? (
            <a
              className="resume-tag"
              href={resume.webViewLink}
              target="_blank"
              rel="noreferrer"
              onPointerDown={stopDrag}
              title={resumeFile}
              aria-label={`Resume added: ${resumeFile}`}
            >
              <FileText size={12} aria-hidden="true" />
              Resume added
            </a>
          ) : (
            <span className="resume-tag" role="img" title={resumeFile} aria-label={`Resume added: ${resumeFile}`}>
              <FileText size={12} aria-hidden="true" />
              Resume added
            </span>
          ))}
        {job.salary && <span className="salary">{job.salary}</span>}
        <span className="age">
          <Clock size={12} aria-hidden="true" />
          {age === 'today' ? 'Today' : age}
        </span>
      </div>

      {inInterview && <StagePill stage={stage} onChange={s => onStageChange(job, s)} />}
      {canHaveDate &&
        (interview ? (
          <>
            <InterviewBox interview={interview} now={now} onOpen={() => onOpenInterview(job)} />
            <SyncState interview={interview} now={now} syncing={syncing} onResync={onResync} />
          </>
        ) : (
          <button
            type="button"
            className="add-date"
            onPointerDown={stopDrag}
            onClick={() => onOpenInterview(job)}
          >
            <CalendarPlus size={14} aria-hidden="true" /> Add date
          </button>
        ))}

      {job.followUpLink &&
        (job.status === 'rejected' ? (
          <p className="followup-closed">
            <CheckCircle2 size={13} aria-hidden="true" /> Follow-up closed automatically
          </p>
        ) : (
          <FollowUpBlock job={job} now={now} onOpen={() => onOpenFollowUp(job)} />
        ))}
    </>
  )
}

function InterviewBox({ interview, now, onOpen }) {
  const s = interviewSummary(interview, now)
  if (s.past) {
    return (
      <button type="button" className="interview-box past" onPointerDown={stopDrag} onClick={onOpen}>
        Interview was {s.day}
      </button>
    )
  }
  return (
    <button
      type="button"
      className="interview-box"
      onPointerDown={stopDrag}
      onClick={onOpen}
      title="Change interview date"
    >
      <span className="ib-day">
        {s.day}
        {s.calendar === 'synced' && <Check size={13} className="ok" aria-hidden="true" />}
      </span>
      <span className="ib-time">{s.time}</span>
      {s.localTime && <span className="ib-local">= {s.localTime}</span>}
      <span className="ib-when">
        {s.relative}
        {s.calendar === 'off' && ' · Not in calendar'}
        {s.calendar === 'synced' && <span className="ok"> · In Google Calendar</span>}
      </span>
    </button>
  )
}

// Under the date box while an upcoming interview still has to reach Google Calendar.
function SyncState({ interview, now, syncing, onResync }) {
  const summary = interviewSummary(interview, now)
  const pending = summary.calendar === 'not-synced' && !summary.past
  useEffect(() => {
    if (pending) prepareGoogle() // so "Reconnect" can open the pop-up on the first click
  }, [pending])
  if (!pending) return null
  if (syncing) return <p className="sync-state">Adding to Google Calendar…</p>
  return (
    <button
      type="button"
      className="sync-state warn"
      onPointerDown={stopDrag}
      onClick={onResync}
      title={interview.syncError || 'Reconnect Google and try again'}
    >
      Not synced · Reconnect
    </button>
  )
}

function FollowUpBlock({ job, now, onOpen }) {
  const pending = pendingInfo(job.followUpSince || job.dateApplied, now)
  const source = followUpSource(job.followUpLink)
  const latest = job.followUpLog?.[0]
  return (
    <div className="followup">
      <div className="followup-row">
        <button
          type="button"
          className={`pending-badge tone-${pending.tone}`}
          onPointerDown={stopDrag}
          onClick={onOpen}
          title="Open follow-up"
        >
          <Clock size={12} aria-hidden="true" /> Pending · {pending.label}
        </button>
        <a
          className="source-chip"
          href={job.followUpLink}
          target="_blank"
          rel="noreferrer"
          onPointerDown={stopDrag}
          title={`Open ${source} conversation`}
        >
          <SourceIcon source={source} size={12} /> {source}
        </a>
      </div>
      {latest && (
        <p className="latest-comment">
          <strong>{latest.status}</strong> {latest.comment}
        </p>
      )}
    </div>
  )
}

const MENU_ITEM_HEIGHT = 36

// The stage pill opens a small menu to change the Interview sub-stage.
function StagePill({ stage, onChange }) {
  const [menu, setMenu] = useState(null) // { top, left } while open
  const buttonRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!menu) return undefined
    const close = () => setMenu(null)
    const onPointer = e => {
      if (!menuRef.current?.contains(e.target) && !buttonRef.current?.contains(e.target)) close()
    }
    const onKey = e => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  function toggle() {
    if (menu) {
      setMenu(null)
      return
    }
    const r = buttonRef.current.getBoundingClientRect()
    const height = INTERVIEW_STAGES.length * MENU_ITEM_HEIGHT + 12
    const below = r.bottom + 6 + height <= window.innerHeight
    setMenu({
      top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - height),
      left: Math.min(r.left, window.innerWidth - 220),
    })
  }

  const hold = stage === 'On Hold'
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`stage-pill${hold ? ' hold' : ''}`}
        onPointerDown={stopDrag}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        aria-label={`Interview stage: ${stage}. Change stage`}
      >
        {hold ? <Pause size={12} aria-hidden="true" /> : <span className="stage-dot" aria-hidden="true" />}
        {stage}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            className="stage-menu"
            role="menu"
            aria-label="Interview stage"
            style={menu}
            onPointerDown={stopDrag}
          >
            {INTERVIEW_STAGES.map(s => (
              <button
                key={s}
                type="button"
                role="menuitemradio"
                aria-checked={s === stage}
                className={s === 'On Hold' ? 'hold' : ''}
                onClick={() => {
                  setMenu(null)
                  if (s !== stage) onChange(s)
                }}
              >
                {s === 'On Hold' ? (
                  <Pause size={13} aria-hidden="true" />
                ) : (
                  <span className="stage-dot" aria-hidden="true" />
                )}
                {s}
                {s === stage && <Check size={14} className="check" aria-hidden="true" />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
