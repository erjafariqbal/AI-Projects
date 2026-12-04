import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { Briefcase, Link2, Mail } from 'lucide-react'
import { connectGoogle, prepareGoogle, useGoogle } from './google'

// Pop-ups currently open, so Escape closes only the top one.
const openModals = []

// Glass pop-up over a dimmed, blurred page. With `sheet`, it becomes a bottom sheet on tablets.
export function Modal({ onClose, labelledBy, className = '', sheet = false, children }) {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    const token = {}
    openModals.push(token)
    const onKey = e => {
      if (e.key === 'Escape' && openModals[openModals.length - 1] === token) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      openModals.splice(openModals.indexOf(token), 1)
    }
  }, [])

  return (
    <div className={`overlay${sheet ? ' sheet-overlay' : ''}`} onMouseDown={() => closeRef.current()}>
      <motion.div
        className={`modal${sheet ? ' sheet' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onMouseDown={e => e.stopPropagation()}
        initial={{ opacity: 0, scale: 0.95, y: sheet ? 24 : 0 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      >
        {sheet && <div className="grabber" aria-hidden="true" />}
        {children}
      </motion.div>
    </div>
  )
}

// iOS segmented control with a sliding selection.
export function Segmented({ options, value, onChange, ariaLabel, className = '' }) {
  const index = Math.max(0, options.findIndex(o => o.value === value))
  return (
    <div
      className={`segmented ${className}`}
      role="radiogroup"
      aria-label={ariaLabel}
      style={{ '--count': options.length, '--index': index }}
    >
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// iOS switch (green when on).
export function Switch({ checked, onChange, label, id, disabled = false }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch${checked ? ' on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  )
}

export function ConnectButton({ className }) {
  const google = useGoogle()
  useEffect(() => {
    prepareGoogle()
  }, [])
  return (
    <button type="button" className={className} disabled={google.loading} onClick={connectGoogle}>
      {google.loading
        ? 'Loading Google…'
        : google.status === 'connecting'
          ? 'Waiting for Google…'
          : 'Connect Google Drive'}
    </button>
  )
}

// iOS-style alert. Two actions sit side by side; three or more stack.
export function ConfirmDialog({ title, message, actions, onClose }) {
  return (
    <Modal onClose={onClose} labelledBy="alert-title" className="alert">
      <h2 id="alert-title">{title}</h2>
      {message && <p>{message}</p>}
      <div
        className={`alert-actions${actions.length > 2 ? ' stacked' : ''}`}
        style={{ '--count': Math.min(actions.length, 2) }}
      >
        {actions.map(a => (
          <button
            key={a.label}
            type="button"
            disabled={a.disabled}
            autoFocus={a.bold}
            className={[a.destructive && 'destructive', a.bold && 'bold'].filter(Boolean).join(' ')}
            onClick={() => {
              onClose()
              a.onClick?.()
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
    </Modal>
  )
}

export function LinkedInIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
    </svg>
  )
}

export function SourceIcon({ source, size = 13 }) {
  if (source === 'Gmail') return <Mail size={size} aria-hidden="true" />
  if (source === 'Naukri') return <Briefcase size={size} aria-hidden="true" />
  if (source === 'LinkedIn') return <LinkedInIcon size={size} />
  return <Link2 size={size} aria-hidden="true" />
}
