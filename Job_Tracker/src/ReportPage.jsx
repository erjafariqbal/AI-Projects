import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, FileDown, Pause, RotateCcw } from 'lucide-react'
import { STATUSES } from './constants'
import { formatRange, RANGE_PRESETS, rangeFor } from './dates'
import {
  buildReport,
  DEFAULT_FILTERS,
  describeFilters,
  exportReportPdf,
  filterJobs,
  resumeOptions,
} from './report'
import { Segmented } from './ui'

const DETAIL_COLUMNS = [
  { key: 'company', label: 'Company' },
  { key: 'role', label: 'Role' },
  { key: 'resume', label: 'Resume' },
  { key: 'dateApplied', label: 'Date Applied' },
  { key: 'status', label: 'Status' },
  { key: 'daysSince', label: 'Days Since', num: true },
  { key: 'salary', label: 'Salary' },
]

const SALARY_OPTIONS = [
  { value: 'all', label: 'All jobs' },
  { value: 'only', label: 'Only with salary' },
]

const statusColor = id => STATUSES.find(s => s.id === id)?.color

export default function ReportPage({ jobs, resumes, now }) {
  const [draft, setDraft] = useState(DEFAULT_FILTERS)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [sort, setSort] = useState({ key: 'dateApplied', dir: 'desc' })
  const [exporting, setExporting] = useState(false)

  const { range, jobs: matched } = useMemo(
    () => filterJobs(jobs, resumes, filters, now),
    [jobs, resumes, filters, now],
  )
  const report = useMemo(() => buildReport(matched, resumes, now), [matched, resumes, now])
  const sortedDetails = useMemo(() => {
    const rows = [...report.details]
    rows.sort((a, b) => {
      const av = a[sort.key]
      const bv = b[sort.key]
      const cmp = typeof av === 'number' ? av - bv : String(av).localeCompare(String(bv))
      return sort.dir === 'asc' ? cmp : -cmp
    })
    return rows
  }, [report.details, sort])

  const draftRange = rangeFor(draft.preset, new Date(now), { from: draft.customFrom, to: draft.customTo })
  const presetLabel = RANGE_PRESETS.find(p => p.id === filters.preset)?.label
  const subtitle = `${presetLabel} · ${formatRange(range, { weekday: false })} · ${matched.length} ${
    matched.length === 1 ? 'job matches' : 'jobs match'
  } your filters`

  const set = (key, value) => setDraft(d => ({ ...d, [key]: value }))
  const toggleIn = (key, id) =>
    setDraft(d => ({
      ...d,
      [key]: d[key].includes(id) ? d[key].filter(x => x !== id) : [...d[key], id],
    }))
  const sortBy = key =>
    setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))

  async function exportPdf() {
    setExporting(true)
    try {
      await exportReportPdf({
        report: { ...report, details: sortedDetails },
        range,
        subtitle,
        filterLines: describeFilters(filters, resumes, range),
      })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="report">
      <header className="report-head glass">
        <Link to="/" className="glass-btn">
          <ArrowLeft size={16} aria-hidden="true" /> Back to Board
        </Link>
        <div className="titles">
          <h1>Report</h1>
          <p className="muted">{subtitle}</p>
        </div>
        <button type="button" className="primary" onClick={exportPdf} disabled={exporting}>
          <FileDown size={16} aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export PDF'}
        </button>
      </header>

      <section className="panel glass filters" aria-labelledby="filters-title">
        <h2 id="filters-title">Filters</h2>
        <div className="filters-grid">
          <div className="field">
            <label htmlFor="f-range">Date Range</label>
            <select id="f-range" value={draft.preset} onChange={e => set('preset', e.target.value)}>
              {RANGE_PRESETS.map(p => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <small className="muted">{formatRange(draftRange)}</small>
          </div>
          {draft.preset === 'custom' && (
            <div className="field">
              <span className="label">Custom Range</span>
              <div className="pair">
                <input
                  type="date"
                  aria-label="From"
                  value={draft.customFrom}
                  onChange={e => set('customFrom', e.target.value)}
                />
                <input
                  type="date"
                  aria-label="To"
                  value={draft.customTo}
                  onChange={e => set('customTo', e.target.value)}
                />
              </div>
            </div>
          )}
          <div className="field">
            <label htmlFor="f-company">Company</label>
            <input
              id="f-company"
              type="search"
              placeholder="e.g. Contoso"
              value={draft.company}
              onChange={e => set('company', e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="f-keyword">Role / Keyword</label>
            <input
              id="f-keyword"
              type="search"
              placeholder="e.g. SDET, Playwright, QA Lead"
              value={draft.keyword}
              onChange={e => set('keyword', e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <span className="label">Status</span>
          <div className="chip-row">
            {STATUSES.map(s => {
              const on = draft.statuses.includes(s.id)
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`chip toggle${on ? ' active' : ''}`}
                  style={{ '--accent': s.color }}
                  aria-pressed={on}
                  onClick={() => toggleIn('statuses', s.id)}
                >
                  <span className="status-dot" aria-hidden="true" />
                  {s.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="field">
          <span className="label">Resume Used</span>
          <div className="chip-row">
            {resumeOptions(resumes).map(r => {
              const on = !draft.excludedResumes.includes(r.id)
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`chip toggle${on ? ' active' : ''}`}
                  style={{ '--accent': 'var(--blue)' }}
                  aria-pressed={on}
                  onClick={() => toggleIn('excludedResumes', r.id)}
                >
                  {r.name}
                </button>
              )
            })}
          </div>
        </div>

        <div className="filter-foot">
          <div className="field">
            <span className="label">Salary Mentioned</span>
            <Segmented
              ariaLabel="Salary mentioned"
              options={SALARY_OPTIONS}
              value={draft.salaryOnly ? 'only' : 'all'}
              onChange={v => set('salaryOnly', v === 'only')}
            />
          </div>
          <div className="filter-actions">
            <button
              type="button"
              className="glass-btn"
              onClick={() => {
                setDraft(DEFAULT_FILTERS)
                setFilters(DEFAULT_FILTERS)
              }}
            >
              <RotateCcw size={15} aria-hidden="true" /> Reset
            </button>
            <button type="button" className="primary" onClick={() => setFilters(draft)}>
              Apply Filters
            </button>
          </div>
        </div>
      </section>

      <div className="report-grid">
        <section className="panel glass" aria-labelledby="r-summary">
          <h2 id="r-summary">Summary</h2>
          <table className="data">
            <thead>
              <tr>
                <th>Stage</th>
                <th className="num">Count</th>
                <th className="num">% of Total</th>
              </tr>
            </thead>
            <tbody>
              {report.stages.map(s => (
                <tr key={s.id}>
                  <td>
                    <span className="status-dot" style={{ '--accent': s.color }} aria-hidden="true" />
                    {s.label}
                  </td>
                  <td className="num">{s.count}</td>
                  <td className="num">{s.pct}%</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num">{report.total}</td>
                <td className="num">{report.total ? '100%' : '0%'}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section className="panel glass" aria-labelledby="r-chart">
          <h2 id="r-chart">Jobs by Stage</h2>
          <StageBars stages={report.stages} />
        </section>

        <section className="panel glass" aria-labelledby="r-interview">
          <h2 id="r-interview">Interview by Stage</h2>
          <table className="data">
            <thead>
              <tr>
                <th>Stage</th>
                <th className="num">Count</th>
              </tr>
            </thead>
            <tbody>
              {report.interviewStages.map(s => (
                <tr key={s.stage}>
                  <td>
                    {s.stage === 'On Hold' ? (
                      <Pause size={12} className="hold-icon" aria-hidden="true" />
                    ) : (
                      <span className="status-dot" style={{ '--accent': 'var(--interview)' }} aria-hidden="true" />
                    )}
                    {s.stage}
                  </td>
                  <td className="num">{s.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel glass" aria-labelledby="r-resume">
          <h2 id="r-resume">Resume Performance</h2>
          {report.resumeRows.length === 0 ? (
            <p className="muted">No resumes yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Resume</th>
                    <th className="num">Applied</th>
                    <th className="num">Interviews</th>
                    <th className="num">Offers</th>
                    <th className="num">Interview Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {report.resumeRows.map(r => (
                    <tr key={r.id}>
                      <td>{r.name}</td>
                      <td className="num">{r.applied}</td>
                      <td className="num">{r.interviews}</td>
                      <td className="num">{r.offers}</td>
                      <td className="num">{r.rate === null ? '—' : `${r.rate}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="panel glass" aria-labelledby="r-details">
        <h2 id="r-details">Job Details</h2>
        {sortedDetails.length === 0 ? (
          <p className="muted">No jobs match these filters.</p>
        ) : (
          <div className="table-wrap">
            <table className="data details">
              <thead>
                <tr>
                  {DETAIL_COLUMNS.map(c => {
                    const active = sort.key === c.key
                    return (
                      <th
                        key={c.key}
                        className={c.num ? 'num' : ''}
                        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      >
                        <button type="button" className="sort-btn" onClick={() => sortBy(c.key)}>
                          {c.label}
                          {active &&
                            (sort.dir === 'asc' ? (
                              <ArrowUp size={12} aria-hidden="true" />
                            ) : (
                              <ArrowDown size={12} aria-hidden="true" />
                            ))}
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {sortedDetails.map(d => (
                  <tr key={d.id}>
                    <td className="strong">{d.company}</td>
                    <td>{d.role}</td>
                    <td>{d.resume}</td>
                    <td>{d.dateApplied}</td>
                    <td>
                      <span className="status-dot" style={{ '--accent': statusColor(d.statusId) }} aria-hidden="true" />
                      {d.status}
                    </td>
                    <td className="num">{d.daysSince}</td>
                    <td>{d.salary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

// Horizontal bars, one per stage in its status colour, labelled with the stage and count.
function StageBars({ stages }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...stages.map(s => s.count))
  return (
    <div
      className="bars"
      role="img"
      aria-label={`Jobs by stage: ${stages.map(s => `${s.label} ${s.count}`).join(', ')}`}
    >
      {stages.map(s => (
        <div
          key={s.id}
          className={`bar-row${hover === s.id ? ' hover' : ''}`}
          style={{ '--accent': s.color, '--w': s.count / max }}
          onMouseEnter={() => setHover(s.id)}
          onMouseLeave={() => setHover(null)}
        >
          <span className="bar-label">{s.label}</span>
          <div className="bar-area">
            <span className="bar" />
            <span className="bar-value">{s.count}</span>
          </div>
          {hover === s.id && (
            <span className="bar-tip" role="tooltip">
              {s.label}: {s.count} {s.count === 1 ? 'job' : 'jobs'} · {s.pct}% of total
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
