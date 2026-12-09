import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, Cloud, CloudOff, Download, LogOut, Moon, Plus, Search, Sun, Upload } from 'lucide-react'
import { useGoogle } from './google'
import { Segmented, Switch } from './ui'

const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

const DRIVE_LABELS = { connected: 'Connected', expired: 'Reconnect' }

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
]

export default function Toolbar({
  query,
  onQuery,
  sort,
  onSort,
  theme,
  onToggleTheme,
  onImport,
  onExport,
  onOpenGoogle,
  onAddJob,
  onSignOut,
}) {
  const searchRef = useRef(null)
  const fileRef = useRef(null)
  const google = useGoogle()
  const DriveIcon = google.status === 'connected' ? Cloud : CloudOff

  // ⌘K / Ctrl+K focuses the search field.
  useEffect(() => {
    const onKey = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header className="toolbar glass">
      <h1>Job Tracker</h1>
      <label className="search-pill">
        <Search size={16} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          placeholder="Search company or role"
          aria-label="Search company or role"
          value={query}
          onChange={e => onQuery(e.target.value)}
        />
        <kbd>{isApple ? '⌘K' : 'Ctrl K'}</kbd>
      </label>
      <Segmented ariaLabel="Sort by date" options={SORT_OPTIONS} value={sort} onChange={onSort} />
      <div className="theme-switch">
        <Sun size={15} aria-hidden="true" />
        <Switch checked={theme === 'dark'} onChange={onToggleTheme} label="Dark mode" />
        <Moon size={15} aria-hidden="true" />
      </div>
      <button type="button" className="glass-btn" onClick={() => fileRef.current?.click()}>
        <Upload size={16} aria-hidden="true" /> Import
      </button>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onImport} />
      <button type="button" className="glass-btn" onClick={onExport}>
        <Download size={16} aria-hidden="true" /> Export
      </button>
      <button
        type="button"
        className="glass-btn drive-status"
        onClick={onOpenGoogle}
        title={google.email ? `Google Drive · ${google.email}` : 'Google Drive'}
      >
        <DriveIcon size={16} aria-hidden="true" /> {DRIVE_LABELS[google.status] ?? 'Not connected'}
      </button>
      <Link className="glass-btn" to="/report">
        <BarChart3 size={16} aria-hidden="true" /> Report
      </Link>
      <button type="button" className="glass-btn" onClick={onSignOut}>
        <LogOut size={16} aria-hidden="true" /> Sign out
      </button>
      <button type="button" className="primary" onClick={onAddJob}>
        <Plus size={16} aria-hidden="true" /> Add Job
      </button>
    </header>
  )
}
