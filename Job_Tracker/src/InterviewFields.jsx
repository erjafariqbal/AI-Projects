import { useEffect, useMemo, useRef, useState } from 'react'
import { Calendar, Clock } from 'lucide-react'
import { prepareGoogle, requestCalendarAccess, useGoogle } from './google'
import { DURATIONS, timeZoneLabel, timeZoneOptions } from './interviews'
import { todayStr } from './jobUtils'
import { ConnectButton, Switch } from './ui'

// Opens the browser's own calendar or time picker.
function openPicker(input) {
  input.focus()
  try {
    input.showPicker?.()
  } catch {
    // Some browsers refuse showPicker here; typing in the focused field still works.
  }
}

// A date or time input with an icon that is visible in every browser.
function PickerInput({ icon: Icon, iconLabel, ...props }) {
  const ref = useRef(null)
  return (
    <span className="picker-field">
      <input {...props} ref={ref} onClick={e => openPicker(e.currentTarget)} />
      <button
        type="button"
        className="picker-btn"
        aria-label={iconLabel}
        title={iconLabel}
        onClick={() => openPicker(ref.current)}
      >
        <Icon size={16} aria-hidden="true" />
      </button>
    </span>
  )
}

// "Add to Google Calendar". The Calendar permission is asked for the first time it's turned on.
export function CalendarSwitchRow({ id, checked, onChange }) {
  const google = useGoogle()
  const [problem, setProblem] = useState('')
  const problemRef = useRef(null)
  useEffect(() => {
    problemRef.current?.scrollIntoView({ block: 'nearest' })
  }, [problem])
  useEffect(() => {
    prepareGoogle()
  }, [])
  const signedIn = google.status === 'connected'

  async function toggle(on) {
    setProblem('')
    onChange(on)
    if (!on || google.calendar) return
    const result = await requestCalendarAccess()
    if (!result.ok && result.error) {
      onChange(false)
      setProblem(result.error)
    }
  }

  return (
    <div className="ios-row">
      <div className="grow">
        <label htmlFor={id}>
          Add to Google Calendar <em className="tag">optional</em>
        </label>
        <small className="muted">“Job Interviews” calendar · email reminder 30 minutes before</small>
        {!signedIn && (
          <small className="muted connect-hint">
            Connect Google to use <ConnectButton className="glass-btn small" />
          </small>
        )}
        {!signedIn && google.error && <small className="error">{google.error}</small>}
        {google.calendarPending && (
          <small className="muted" role="status">
            Waiting for Google Calendar permission…
          </small>
        )}
        {problem && (
          <small ref={problemRef} className="error" role="alert">
            {problem}
          </small>
        )}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={!signedIn}
        onChange={toggle}
        label="Add to Google Calendar"
      />
    </div>
  )
}

// The switch's starting position: the saved choice, or the last one if it can be used right now.
export function useCalendarChoice(existing, settings) {
  const google = useGoogle()
  const initial = interview =>
    interview
      ? Boolean(interview.addToCalendar)
      : Boolean(settings.lastAddToCalendar) && google.status === 'connected' && google.calendar
  const [choice, setChoice] = useState(() => initial(existing))
  return [choice, setChoice, interview => setChoice(initial(interview))]
}

const durationLabel = mins =>
  mins < 60 ? `${mins} minutes` : mins === 60 ? '1 hour' : `${mins / 60} hours`

// Date, Time, Duration and Time zone. `variant="rows"` renders iOS grouped rows for the form.
export default function InterviewFields({
  value,
  onChange,
  dateLabel = 'Date',
  showDuration = true,
  variant = 'grid',
  idPrefix = 'interview',
}) {
  const set = (key, next) => onChange({ ...value, [key]: next })
  const zones = useMemo(() => {
    const list = timeZoneOptions()
    return list.includes(value.timeZone) ? list : [value.timeZone, ...list]
  }, [value.timeZone])

  const ids = {
    date: `${idPrefix}-date`,
    time: `${idPrefix}-time`,
    duration: `${idPrefix}-duration`,
    zone: `${idPrefix}-zone`,
  }
  const controls = {
    date: (
      <PickerInput
        icon={Calendar}
        iconLabel="Open calendar"
        id={ids.date}
        type="date"
        min={todayStr()}
        value={value.date}
        onChange={e => set('date', e.target.value)}
      />
    ),
    time: (
      <PickerInput
        icon={Clock}
        iconLabel="Open time picker"
        id={ids.time}
        type="time"
        step="900"
        value={value.time}
        onChange={e => set('time', e.target.value)}
      />
    ),
    duration: (
      <select
        id={ids.duration}
        value={value.durationMins}
        onChange={e => set('durationMins', Number(e.target.value))}
      >
        {DURATIONS.map(mins => (
          <option key={mins} value={mins}>
            {durationLabel(mins)}
          </option>
        ))}
      </select>
    ),
    zone: (
      <select id={ids.zone} value={value.timeZone} onChange={e => set('timeZone', e.target.value)}>
        {zones.map(zone => (
          <option key={zone} value={zone}>
            {timeZoneLabel(zone)}
          </option>
        ))}
      </select>
    ),
  }
  const fields = [
    { key: 'date', label: dateLabel },
    { key: 'time', label: 'Time' },
    ...(showDuration ? [{ key: 'duration', label: 'Duration' }] : []),
    { key: 'zone', label: 'Time zone' },
  ]

  if (variant === 'rows') {
    return fields.map(f => (
      <div key={f.key} className="ios-row">
        <label htmlFor={ids[f.key]}>{f.label}</label>
        {controls[f.key]}
      </div>
    ))
  }
  return (
    <div className="field-grid">
      {fields.map(f => (
        <div key={f.key} className="field">
          <label htmlFor={ids[f.key]}>{f.label}</label>
          {controls[f.key]}
        </div>
      ))}
    </div>
  )
}
