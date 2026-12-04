import { INTERVIEW_STAGES, STATUSES } from './constants'
import { daysBetween, formatRange, inRange, parseDay, RANGE_PRESETS, rangeFor } from './dates'
import { isApplied, reachedInterviewOrOffer } from './jobUtils'

export const NO_RESUME = '__none__'

const statusLabel = id => STATUSES.find(s => s.id === id)?.label ?? id

// True if the job moved into `status` during the range (from its status history).
export const movedInto = (job, status, range) =>
  job.history.some(h => h.status === status && inRange(new Date(h.at), range))

// Summary strip: jobs that moved into each stage in the period, and the response rate.
export function summaryStats(jobs, range) {
  const count = status => jobs.filter(j => movedInto(j, status, range)).length
  const applied = jobs.filter(j => movedInto(j, 'applied', range))
  const responded = applied.filter(reachedInterviewOrOffer).length
  return {
    applied: applied.length,
    followups: count('followup'),
    interviews: count('interview'),
    offers: count('offer'),
    rejected: count('rejected'),
    responseRate: applied.length ? Math.round((responded / applied.length) * 100) : 0,
  }
}

export const DEFAULT_FILTERS = {
  preset: 'last30',
  customFrom: '',
  customTo: '',
  company: '',
  keyword: '',
  statuses: STATUSES.map(s => s.id),
  excludedResumes: [],
  salaryOnly: false,
}

export const resumeKey = (job, resumes) =>
  job.resumeId && resumes.some(r => r.id === job.resumeId) ? job.resumeId : NO_RESUME

export const resumeOptions = resumes => [
  ...resumes.map(r => ({ id: r.id, name: r.name })),
  { id: NO_RESUME, name: 'No resume' },
]

// A job matches the date range if its date applied or any status change falls inside it.
export function filterJobs(jobs, resumes, filters, now) {
  const range = rangeFor(filters.preset, new Date(now), {
    from: filters.customFrom,
    to: filters.customTo,
  })
  const company = filters.company.trim().toLowerCase()
  const keyword = filters.keyword.trim().toLowerCase()
  const matched = jobs.filter(job => {
    const dated =
      inRange(parseDay(job.dateApplied), range) ||
      job.history.some(h => inRange(new Date(h.at), range))
    return (
      dated &&
      (!company || job.company.toLowerCase().includes(company)) &&
      (!keyword || `${job.role} ${job.notes ?? ''}`.toLowerCase().includes(keyword)) &&
      filters.statuses.includes(job.status) &&
      !filters.excludedResumes.includes(resumeKey(job, resumes)) &&
      (!filters.salaryOnly || Boolean(job.salary?.trim()))
    )
  })
  return { range, jobs: matched }
}

export function buildReport(jobs, resumes, now) {
  const total = jobs.length
  const stages = STATUSES.map(s => {
    const count = jobs.filter(j => j.status === s.id).length
    return { ...s, count, pct: total ? Math.round((count / total) * 100) : 0 }
  })
  const interviewStages = INTERVIEW_STAGES.map(stage => ({
    stage,
    count: jobs.filter(j => j.status === 'interview' && (j.interviewStage ?? 'Scheduled') === stage)
      .length,
  }))
  const resumeRows = resumeOptions(resumes)
    .map(r => {
      const used = jobs.filter(j => resumeKey(j, resumes) === r.id)
      const applied = used.filter(isApplied)
      return {
        ...r,
        used: used.length,
        applied: applied.length,
        interviews: used.filter(j => j.history.some(h => h.status === 'interview')).length,
        offers: used.filter(j => j.history.some(h => h.status === 'offer')).length,
        rate: applied.length
          ? Math.round((applied.filter(reachedInterviewOrOffer).length / applied.length) * 100)
          : null,
      }
    })
    .filter(r => r.id !== NO_RESUME || r.used > 0)
  const details = jobs.map(j => ({
    id: j.id,
    company: j.company,
    role: j.role,
    resume: resumes.find(r => r.id === j.resumeId)?.name ?? '—',
    dateApplied: j.dateApplied,
    statusId: j.status,
    status:
      j.status === 'interview' ? `Interview · ${j.interviewStage ?? 'Scheduled'}` : statusLabel(j.status),
    daysSince: Math.max(0, daysBetween(parseDay(j.dateApplied), new Date(now))),
    salary: j.salary || '—',
  }))
  return { total, stages, interviewStages, resumeRows, details }
}

export function describeFilters(filters, resumes, range) {
  const preset = RANGE_PRESETS.find(p => p.id === filters.preset)?.label
  const options = resumeOptions(resumes)
  const lines = [`Date range: ${preset} (${formatRange(range, { weekday: false })})`]
  if (filters.company.trim()) lines.push(`Company: ${filters.company.trim()}`)
  if (filters.keyword.trim()) lines.push(`Role / keyword: ${filters.keyword.trim()}`)
  lines.push(
    `Status: ${
      filters.statuses.length === STATUSES.length
        ? 'All'
        : filters.statuses.map(statusLabel).join(', ') || 'None'
    }`,
  )
  lines.push(
    `Resume used: ${
      filters.excludedResumes.length
        ? options
            .filter(r => !filters.excludedResumes.includes(r.id))
            .map(r => r.name)
            .join(', ') || 'None'
        : 'All'
    }`,
  )
  lines.push(`Salary mentioned: ${filters.salaryOnly ? 'Only with salary' : 'All jobs'}`)
  return lines
}

// The PDF's built-in font has no ₹ sign and no narrow spaces, so swap those out.
const pdfText = value =>
  String(value ?? '')
    .replace(/₹/g, 'Rs ')
    .replace(/[  ]/g, ' ')
    .replace(/[^\x20-\x7e¡-ÿ–—‘’“”•…]/g, '')

export async function exportReportPdf({ report, range, subtitle, filterLines }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const margin = 40
  const pageHeight = doc.internal.pageSize.getHeight()
  let y = 56

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(20)
  doc.setTextColor(28, 28, 30)
  doc.text('Job Tracker Report', margin, y)
  y += 18
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(110, 110, 115)
  doc.text(pdfText(subtitle), margin, y)
  y += 24

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(28, 28, 30)
  doc.text('Filters', margin, y)
  y += 14
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(60, 60, 67)
  filterLines.forEach(line => {
    doc.text(pdfText(line), margin, y)
    y += 13
  })
  y += 12

  const table = (title, head, body, foot) => {
    if (y > pageHeight - 120) {
      doc.addPage()
      y = 56
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(28, 28, 30)
    doc.text(title, margin, y)
    autoTable(doc, {
      startY: y + 8,
      head: [head],
      body: body.map(row => row.map(pdfText)),
      foot: foot ? [foot.map(pdfText)] : undefined,
      theme: 'striped',
      margin: { left: margin, right: margin },
      styles: { fontSize: 9, cellPadding: 5, textColor: [28, 28, 30] },
      headStyles: { fillColor: [10, 132, 255], textColor: 255 },
      footStyles: { fillColor: [242, 242, 247], textColor: [28, 28, 30], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 248, 252] },
    })
    y = doc.lastAutoTable.finalY + 26
  }

  table(
    'Summary',
    ['Stage', 'Count', '% of Total'],
    report.stages.map(s => [s.label, s.count, `${s.pct}%`]),
    ['Total', report.total, report.total ? '100%' : '0%'],
  )
  table(
    'Interview by Stage',
    ['Stage', 'Count'],
    report.interviewStages.map(s => [s.stage, s.count]),
  )
  table(
    'Resume Performance',
    ['Resume', 'Applied', 'Interviews', 'Offers', 'Interview Rate'],
    report.resumeRows.map(r => [r.name, r.applied, r.interviews, r.offers, r.rate === null ? '—' : `${r.rate}%`]),
  )
  table(
    'Job Details',
    ['Company', 'Role', 'Resume', 'Date Applied', 'Status', 'Days Since', 'Salary'],
    report.details.map(d => [d.company, d.role, d.resume, d.dateApplied, d.status, d.daysSince, d.salary]),
  )

  const iso = date =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  doc.save(`Job_Tracker_Report_${iso(range.from)}_${iso(range.to)}.pdf`)
}
