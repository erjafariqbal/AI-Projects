import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, CircleX, MessagesSquare, Send, TrendingUp, Trophy, Users } from 'lucide-react'
import { formatRange, rangeFor } from './dates'
import { summaryStats } from './report'
import { Segmented } from './ui'

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'thisWeek', label: 'This Week' },
  { value: 'thisMonth', label: 'This Month' },
]

export default function SummaryStrip({ jobs, now }) {
  const [period, setPeriod] = useState('thisWeek')
  const navigate = useNavigate()
  const { range, stats } = useMemo(() => {
    const r = rangeFor(period, new Date(now))
    return { range: r, stats: summaryStats(jobs, r) }
  }, [jobs, period, now])

  const tiles = [
    { label: 'Applied', value: stats.applied, color: 'var(--applied)', icon: Send },
    { label: 'Follow-ups', value: stats.followups, color: 'var(--followup)', icon: MessagesSquare },
    { label: 'Interviews', value: stats.interviews, color: 'var(--interview)', icon: Users },
    { label: 'Offers', value: stats.offers, color: 'var(--offer)', icon: Trophy },
    { label: 'Rejected', value: stats.rejected, color: 'var(--rejected)', icon: CircleX },
    {
      label: 'Response rate',
      value: `${stats.responseRate}%`,
      color: 'var(--indigo)',
      icon: TrendingUp,
      meter: stats.responseRate,
    },
  ]

  return (
    <section className="summary glass" aria-labelledby="summary-title">
      <div className="summary-head">
        <h2 id="summary-title">Summary</h2>
        <span className="range">{formatRange(range)}</span>
        <Segmented ariaLabel="Summary period" options={PERIODS} value={period} onChange={setPeriod} />
        <button type="button" className="glass-btn" onClick={() => navigate('/report')}>
          View Report <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="tiles">
        {tiles.map(t => (
          <div key={t.label} className="tile" style={{ '--accent': t.color }}>
            <i className="tile-icon" aria-hidden="true">
              <t.icon size={17} />
            </i>
            <span>{t.label}</span>
            {/* a new key replays the "pop" when the number changes */}
            <strong key={t.value}>{t.value}</strong>
            {t.meter !== undefined && (
              <b className="tile-meter" style={{ '--pct': t.meter / 100 }} aria-hidden="true" />
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
