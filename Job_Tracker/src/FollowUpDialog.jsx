import { useState } from 'react'
import { Clock, X } from 'lucide-react'
import { formatDay, parseDay } from './dates'
import { FOLLOW_UP_STATUSES, followUpSource, followUpTimeline, pendingInfo } from './followUps'
import { Modal, SourceIcon } from './ui'

// Comments-only follow-up log. No email is sent from the app; the link opens the real conversation.
export default function FollowUpDialog({ job, now, onAddComment, onClose }) {
  const latest = job.followUpLog?.[0]
  const [status, setStatus] = useState(
    FOLLOW_UP_STATUSES.includes(latest?.status) ? latest.status : FOLLOW_UP_STATUSES[0],
  )
  const [comment, setComment] = useState('')
  const since = job.followUpSince || job.dateApplied
  const source = followUpSource(job.followUpLink)
  const pending = pendingInfo(since, now)

  function add() {
    if (!comment.trim()) return
    onAddComment({ status, comment: comment.trim(), at: new Date().toISOString() })
    setComment('')
  }

  return (
    <Modal onClose={onClose} labelledBy="followup-title" className="followup-dialog">
      <div className="panel-head">
        <div>
          <h2 id="followup-title">Follow-up · {job.company}</h2>
          <p className="muted">{job.role}</p>
        </div>
        <button type="button" className="icon-btn close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      <div className="chip-row">
        <a className="chip link" href={job.followUpLink} target="_blank" rel="noreferrer">
          <SourceIcon source={source} size={14} />
          {source === 'Link' ? 'Open conversation' : `Open ${source} conversation`}
        </a>
        <span className={`chip tone-${pending.tone}`}>
          <Clock size={14} aria-hidden="true" />
          Pending since {formatDay(parseDay(since))} · {pending.label}
        </span>
      </div>

      <section className="dialog-section">
        <h3 className="section-title">Current status</h3>
        <div className="chip-row" role="radiogroup" aria-label="Current status">
          {FOLLOW_UP_STATUSES.map(s => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={s === status}
              className={`chip select${s === status ? ' active' : ''}`}
              onClick={() => setStatus(s)}
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      <section className="dialog-section">
        <label className="section-title" htmlFor="followup-comment">
          Add a comment
        </label>
        <textarea
          id="followup-comment"
          rows={3}
          placeholder="e.g. Sent a polite follow-up to the recruiter"
          value={comment}
          onChange={e => setComment(e.target.value)}
        />
        <div className="actions">
          <button type="button" className="primary" disabled={!comment.trim()} onClick={add}>
            Add comment
          </button>
        </div>
      </section>

      <section className="dialog-section">
        <h3 className="section-title">Activity</h3>
        <ol className="timeline">
          {followUpTimeline(job).map((entry, i) => (
            <li key={`${entry.at}-${i}`} className={entry.start ? 'start' : ''}>
              <span className="dot" aria-hidden="true" />
              <div>
                <p className="timeline-head">
                  <strong>{entry.status}</strong>
                  <span className="muted"> · {formatDay(new Date(entry.at))}</span>
                </p>
                <p>{entry.comment}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </Modal>
  )
}
