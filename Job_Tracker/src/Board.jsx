import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDndContext,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { ChevronDown, Inbox, Pause } from 'lucide-react'
import { INTERVIEW_STAGES, STATUSES } from './constants'
import JobCard, { CardBody } from './JobCard'

// Prefer the Interview sub-section under the pointer; otherwise the column.
function collision(args) {
  const hits = pointerWithin(args)
  if (hits.length) return [hits.find(h => String(h.id).startsWith('interview:')) ?? hits[0]]
  return rectIntersection(args)
}

export default function Board({ jobs, cardProps, onMove, showAllStages, onShowAllStages }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const [activeId, setActiveId] = useState(null)
  const activeJob = jobs.find(j => j.id === activeId)

  function handleDragEnd({ active, over }) {
    setActiveId(null)
    const job = jobs.find(j => j.id === active.id)
    if (!job || !over) return
    const [target, stage] = String(over.id).split(':')
    if (target === 'interview') {
      if (job.status === 'interview' && (!stage || stage === job.interviewStage)) return
      onMove(job, 'interview', stage || 'Scheduled') // entering Interview starts at Scheduled
    } else if (target !== job.status) {
      onMove(job, target)
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={e => setActiveId(e.active.id)}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={handleDragEnd}
    >
      <main className="board">
        {STATUSES.map(status => {
          const columnJobs = jobs.filter(j => j.status === status.id)
          return status.id === 'interview' ? (
            <InterviewColumn
              key={status.id}
              status={status}
              jobs={columnJobs}
              cardProps={cardProps}
              showAll={showAllStages}
              onShowAll={onShowAllStages}
            />
          ) : (
            <Column key={status.id} status={status} jobs={columnJobs} cardProps={cardProps} />
          )
        })}
      </main>
      <DragOverlay dropAnimation={null}>
        {activeJob && (
          <div
            className="card overlay"
            style={{ '--accent': STATUSES.find(s => s.id === activeJob.status)?.color }}
          >
            <CardBody job={activeJob} {...cardProps} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function ColumnShell({ status, count, glow, dropRef, action, children }) {
  return (
    <section
      className={`column glass${glow ? ' over' : ''}`}
      style={{ '--accent': status.color }}
      aria-label={`${status.label}, ${count} ${count === 1 ? 'job' : 'jobs'}`}
    >
      <header className="column-head">
        <span className="dot" aria-hidden="true" />
        <span>{status.label}</span>
        {action}
        <span className="count-pill">{count}</span>
      </header>
      <div ref={dropRef} className="cards">
        {children}
      </div>
    </section>
  )
}

function Column({ status, jobs, cardProps }) {
  const { setNodeRef, isOver } = useDroppable({ id: status.id })
  return (
    <ColumnShell status={status} count={jobs.length} glow={isOver} dropRef={setNodeRef}>
      {jobs.map(job => (
        <JobCard key={job.id} job={job} {...cardProps} />
      ))}
      {jobs.length === 0 && <EmptyColumn />}
    </ColumnShell>
  )
}

function EmptyColumn() {
  return (
    <p className="empty">
      <Inbox size={22} aria-hidden="true" />
      Drop jobs here
    </p>
  )
}

function InterviewColumn({ status, jobs, cardProps, showAll, onShowAll }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'interview' })
  const { over } = useDndContext()
  const glow = isOver || String(over?.id ?? '').startsWith('interview:')
  return (
    <ColumnShell
      status={status}
      count={jobs.length}
      glow={glow}
      dropRef={setNodeRef}
      action={
        <button
          type="button"
          className="stages-toggle"
          aria-pressed={showAll}
          title={showAll ? 'Hide empty stages' : 'Show all stages'}
          onClick={() => onShowAll(!showAll)}
        >
          Stages <ChevronDown size={12} aria-hidden="true" />
        </button>
      }
    >
      {INTERVIEW_STAGES.map(stage => {
        const stageJobs = jobs.filter(j => (j.interviewStage ?? 'Scheduled') === stage)
        if (!showAll && stageJobs.length === 0) return null
        return <StageGroup key={stage} stage={stage} jobs={stageJobs} cardProps={cardProps} />
      })}
      {!showAll && jobs.length === 0 && <EmptyColumn />}
    </ColumnShell>
  )
}

// One Interview sub-section. Empty ones collapse to a slim heading.
function StageGroup({ stage, jobs, cardProps }) {
  const { setNodeRef, isOver } = useDroppable({ id: `interview:${stage}` })
  return (
    <div
      ref={setNodeRef}
      className={`stage-group${jobs.length ? '' : ' is-empty'}${isOver ? ' over' : ''}`}
      aria-label={`${stage}, ${jobs.length}`}
    >
      <div className="stage-head">
        {stage === 'On Hold' && <Pause size={11} aria-hidden="true" />}
        <span>{stage}</span>
        <span className="mini-count">{jobs.length}</span>
      </div>
      {jobs.map(job => (
        <JobCard key={job.id} job={job} {...cardProps} />
      ))}
    </div>
  )
}
