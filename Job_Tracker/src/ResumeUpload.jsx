import { useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { RESUME_ACCEPT, ensureFolder, resumeFileError, uploadResumeFile } from './drive'
import { connectGoogle, prepareGoogle, useGoogle } from './google'

const IDLE = { step: '', error: '', done: '', waiting: false }

// Uploads one file at a time. If the sign-in expires, the file is kept and sent after reconnecting.
export function useResumeUpload({ folderId, onFolder, onUploaded }) {
  const google = useGoogle()
  const [progress, setProgress] = useState(IDLE)
  const waitingFile = useRef(null)
  const busy = useRef(false)

  async function upload(file) {
    if (busy.current) return
    waitingFile.current = null
    const invalid = resumeFileError(file)
    if (invalid) {
      setProgress({ ...IDLE, error: invalid })
      return
    }
    busy.current = true
    try {
      setProgress({ ...IDLE, step: 'Preparing the Job_Tracker_Resumes folder…' })
      const folder = await ensureFolder(folderId)
      if (folder !== folderId) await onFolder(folder)
      setProgress({ ...IDLE, step: `Uploading ${file.name}…` })
      const resume = await uploadResumeFile(file, folder)
      await onUploaded(resume)
      setProgress({ ...IDLE, done: `Uploaded ${file.name}` })
    } catch (error) {
      if (error.status === 401) {
        waitingFile.current = file
        setProgress({
          ...IDLE,
          waiting: true,
          error: `Your Google sign-in expired. Reconnect and “${file.name}” will be uploaded.`,
        })
      } else {
        setProgress({ ...IDLE, error: `Upload failed: ${error.message}` })
      }
    } finally {
      busy.current = false
    }
  }

  // Retry as soon as the user has reconnected.
  useEffect(() => {
    if (google.status === 'connected' && waitingFile.current) upload(waitingFile.current)
  }, [google.status])

  return { ...progress, uploading: Boolean(progress.step), upload }
}

// "Upload" when signed in; otherwise the same button starts Google sign-in.
export function ResumeUploadButton({ uploader, label }) {
  const google = useGoogle()
  const input = useRef(null)
  useEffect(() => {
    prepareGoogle()
  }, [])
  const connected = google.status === 'connected'
  const text = uploader.uploading
    ? 'Uploading…'
    : connected
      ? label
      : google.loading
        ? 'Loading Google…'
        : google.status === 'connecting'
          ? 'Waiting for Google…'
          : google.status === 'expired'
            ? 'Reconnect Google Drive'
            : 'Connect Google Drive'
  return (
    <>
      <button
        type="button"
        className="glass-btn small"
        disabled={uploader.uploading || (!connected && google.loading)}
        onClick={() => (connected ? input.current.click() : connectGoogle())}
      >
        <Upload size={13} aria-hidden="true" /> {text}
      </button>
      <input
        ref={input}
        type="file"
        accept={RESUME_ACCEPT}
        hidden
        data-testid="resume-file"
        onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) uploader.upload(file)
        }}
      />
    </>
  )
}

// `signInErrors` is off where the surrounding page already shows them.
export function ResumeUploadStatus({ uploader, signInErrors = true }) {
  const google = useGoogle()
  const ref = useRef(null)
  const signInError = signInErrors && google.status !== 'connected' ? google.error : ''
  const visible = uploader.step || uploader.error || uploader.done || signInError
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [uploader.step, uploader.error, uploader.done, signInError])
  if (!visible) return null
  return (
    <div ref={ref} className="row-note upload-status">
      {uploader.step && (
        <div role="status">
          <span>{uploader.step}</span>
          <progress aria-label="Upload progress" />
        </div>
      )}
      {uploader.done && <span role="status">{uploader.done}</span>}
      {uploader.error && (
        <span className="error" role="alert">
          {uploader.error}
        </span>
      )}
      {uploader.waiting && google.status !== 'connected' && (
        <button type="button" className="glass-btn small" onClick={connectGoogle}>
          Reconnect
        </button>
      )}
      {signInError && (
        <span className="error" role="alert">
          {signInError}
        </span>
      )}
    </div>
  )
}
