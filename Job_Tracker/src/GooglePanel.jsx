import { useState } from 'react'
import {
  CalendarDays,
  Cloud,
  CloudOff,
  ExternalLink,
  FileText,
  FolderOpen,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { formatDay } from './dates'
import { disconnectGoogle, useGoogle } from './google'
import { ResumeUploadButton, ResumeUploadStatus, useResumeUpload } from './ResumeUpload'
import TelegramSection from './TelegramSection'
import { ConnectButton, Modal } from './ui'

const formatSize = bytes =>
  bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

const fileType = resume => (resume.fileName?.split('.').pop() || 'file').toUpperCase()

// Google account, Calendar status and resumes. Drive backup is not built yet.
export default function GooglePanel({
  settings,
  resumes,
  jobs,
  onSaveResume,
  onDriveFolder,
  onRenameResume,
  onDeleteResume,
  telegram,
  onClose,
}) {
  const [renaming, setRenaming] = useState(null) // { id, name }
  const uploader = useResumeUpload({
    folderId: settings.driveFolderId,
    onFolder: onDriveFolder,
    onUploaded: onSaveResume,
  })
  const google = useGoogle()
  const connected = google.status === 'connected'
  const usedIn = id => jobs.filter(j => j.resumeId === id).length

  function saveRename(resume) {
    const name = renaming.name.trim()
    if (name) onRenameResume(resume, name)
    setRenaming(null)
  }

  return (
    <Modal onClose={onClose} labelledBy="google-title" className="google-panel">
      <div className="panel-head">
        <div>
          <h2 id="google-title">Google Drive, Calendar &amp; Resumes</h2>
          <p className="muted">Resume files and backups live in your own Google Drive.</p>
        </div>
        <button type="button" className="icon-btn close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      <section className="ios-section">
        <h3 className="ios-section-title">Account</h3>
        <div className="ios-group">
          <div className="ios-row account-row">
            <span className="status-icon" aria-hidden="true">
              {connected ? <Cloud size={18} /> : <CloudOff size={18} />}
            </span>
            <div className="grow">
              <strong>{connected ? `Connected as ${google.email}` : 'Not connected'}</strong>
              <small className="muted">
                {connected
                  ? 'You stay signed in until you reload or close this page.'
                  : google.status === 'expired'
                    ? 'Your Google sign-in expired. Connect again.'
                    : 'Sign in with your own Google account.'}
              </small>
            </div>
            {connected ? (
              <button type="button" className="glass-btn" onClick={disconnectGoogle}>
                Disconnect
              </button>
            ) : (
              <ConnectButton className="primary" />
            )}
          </div>
          {!connected && google.error && (
            <p className="row-error" role="alert">
              {google.error}
            </p>
          )}
          <div className="ios-row">
            <FolderOpen size={16} className="muted" aria-hidden="true" />
            <span className="grow">Drive folder</span>
            <span className="muted">My Drive / Job_Tracker_Resumes</span>
          </div>
        </div>
      </section>

      <section className="ios-section">
        <h3 className="ios-section-title">Calendar</h3>
        <div className="ios-group">
          <div className="ios-row">
            <CalendarDays size={16} className="muted" aria-hidden="true" />
            <span className="grow">Interview events</span>
            <span className="muted">
              {connected && google.calendar ? 'Calendar access allowed' : 'Not allowed yet'}
            </span>
          </div>
        </div>
        <p className="ios-note">
          Turn on “Add to Google Calendar” on an interview to allow access. Events go to a separate
          “Job Interviews” calendar.
        </p>
      </section>

      <section className="ios-section">
        <div className="section-row">
          <h3 className="ios-section-title">Resumes</h3>
          <ResumeUploadButton uploader={uploader} label="Upload Resume" />
        </div>
        <ResumeUploadStatus uploader={uploader} signInErrors={false} />
        <div className="ios-group">
          {resumes.length === 0 && (
            <div className="ios-row muted">
              No resumes yet. Upload a PDF, DOC or DOCX file up to 5 MB.
            </div>
          )}
          {resumes.map(r => {
            const count = usedIn(r.id)
            const editing = renaming?.id === r.id
            return (
              <div key={r.id} className="ios-row resume-row">
                <FileText size={20} className="resume-icon" aria-hidden="true" />
                <div className="grow">
                  {editing ? (
                    <input
                      aria-label="Resume name"
                      value={renaming.name}
                      autoFocus
                      onChange={e => setRenaming({ id: r.id, name: e.target.value })}
                      onKeyDown={e => e.key === 'Enter' && saveRename(r)}
                    />
                  ) : (
                    <strong>{r.name}</strong>
                  )}
                  <small className="muted">
                    {fileType(r)} · {formatSize(r.fileSize ?? 0)}
                    {r.uploadedAt && ` · Uploaded ${formatDay(new Date(r.uploadedAt))}`} · Used in {count}{' '}
                    {count === 1 ? 'job' : 'jobs'}
                  </small>
                </div>
                <div className="resume-actions">
                  {editing ? (
                    <>
                      <button type="button" className="glass-btn small" onClick={() => saveRename(r)}>
                        Save
                      </button>
                      <button type="button" className="glass-btn small" onClick={() => setRenaming(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <a
                        className={`glass-btn small${r.webViewLink ? '' : ' disabled'}`}
                        href={r.webViewLink || undefined}
                        target="_blank"
                        rel="noreferrer"
                        aria-disabled={!r.webViewLink}
                      >
                        <ExternalLink size={13} aria-hidden="true" /> Open in Drive
                      </a>
                      <button
                        type="button"
                        className="glass-btn small"
                        onClick={() => setRenaming({ id: r.id, name: r.name })}
                      >
                        <Pencil size={13} aria-hidden="true" /> Rename
                      </button>
                      <button
                        type="button"
                        className="glass-btn small danger-text"
                        onClick={() => onDeleteResume(r)}
                      >
                        <Trash2 size={13} aria-hidden="true" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="ios-section">
        <h3 className="ios-section-title">Backup</h3>
        <div className="ios-group">
          <div className="ios-row">
            <span className="grow">Auto-backup to job-tracker-data.json</span>
            <span className="muted">Not available yet</span>
          </div>
          <div className="ios-row">
            <span className="grow muted">Last backup: never</span>
            <button type="button" className="glass-btn small" disabled>
              <RefreshCw size={13} aria-hidden="true" /> Back up now
            </button>
            <button type="button" className="glass-btn small" disabled>
              Restore from Drive
            </button>
          </div>
        </div>
        <p className="ios-note">
          Your jobs are saved in this browser. Use Export on the toolbar for an offline backup.
        </p>
      </section>

      {telegram && <TelegramSection telegram={telegram} jobs={jobs} />}
    </Modal>
  )
}
