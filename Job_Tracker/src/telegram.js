// Telegram leads: reads job posts from a private Telegram channel with the Bot API and
// turns them into Wishlist cards. No React and no IndexedDB in this file, so it can be
// tested in Node with a mocked fetch. The bot token is never logged or stored.

export const API_BASE = 'https://api.telegram.org'
export const PAGE_SIZE = 100
export const ALLOWED_UPDATES = ['message', 'channel_post']
export const NEEDS_DETAILS = 'Needs details'
export const AUTO_CHECK_OPTIONS = [0, 5, 15, 30] // minutes, 0 = Off
export const LOCK_NAME = 'job-tracker-telegram'
export const LEASE_MS = 60000
export const SKIPPED = 'skipped' // another tab is checking

export function readConfig(env = {}) {
  const raw = String(env.VITE_TELEGRAM_AUTO_CHECK_MINUTES ?? '').trim()
  const minutes = Number(raw)
  return {
    token: String(env.VITE_TELEGRAM_BOT_TOKEN ?? '').trim(),
    chatId: String(env.VITE_TELEGRAM_CHAT_ID ?? '').trim(),
    linkBase: String(env.VITE_TELEGRAM_LINK_BASE ?? '').trim().replace(/\/+$/, ''),
    // Production: the app's own server function, which keeps the token (api/telegram.js).
    apiUrl: String(env.VITE_TELEGRAM_API ?? '').trim(),
    defaultMinutes: raw && AUTO_CHECK_OPTIONS.includes(minutes) ? minutes : 15,
  }
}

// Removes the bot token from any text: "/bot<token>/" becomes "/bot***/".
export function redact(text, token) {
  let out = String(text ?? '')
  if (token) out = out.split(token).join('***')
  return out.replace(/\/bot[^/\s]+\//g, '/bot***/').replace(/\b\d{5,}:[A-Za-z0-9_-]{30,}\b/g, '***')
}

export class TelegramError extends Error {
  // kind: unauthorized | conflict | rate-limit | network | api
  constructor(kind, message, extra = {}) {
    super(message)
    this.name = 'TelegramError'
    this.kind = kind
    Object.assign(this, extra)
  }
}

// One Bot API call. A plain GET with no extra headers, so the browser sends no CORS
// preflight (Telegram answers preflight requests with 501).
// With apiUrl, the call goes to the app's server function instead and needs no token.
export async function callApi({ token, method, params = {}, fetchImpl, apiUrl = '' }) {
  const query = new URLSearchParams(apiUrl ? { method } : {})
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      query.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    }
  }
  const qs = query.toString()
  let response
  try {
    const url = apiUrl ? `${apiUrl}?${qs}` : `${API_BASE}/bot${token}/${method}${qs ? `?${qs}` : ''}`
    response = await fetchImpl(url, { cache: 'no-store' })
  } catch (error) {
    throw new TelegramError(
      'network',
      redact(`Can’t reach Telegram. Check your internet connection. (${error?.message || error})`, token),
    )
  }
  let body = null
  try {
    body = await response.json()
  } catch {
    // not JSON
  }
  if (response.ok && body?.ok) return body.result
  const status = body?.error_code ?? response.status
  const description = redact(body?.description || `HTTP ${response.status}`, token)
  const parameters = body?.parameters ?? {}
  if (status === 401 || status === 404) {
    throw new TelegramError(
      'unauthorized',
      `Telegram rejected the bot token (${status}). Check VITE_TELEGRAM_BOT_TOKEN, then press Check now.`,
      { status },
    )
  }
  if (status === 409) {
    const webhook = /webhook/i.test(description)
    throw new TelegramError(
      'conflict',
      webhook
        ? 'This bot has a webhook set, so the app can’t read posts (409).'
        : 'Another app or device is reading this bot’s updates at the same time (409).',
      { status, webhook },
    )
  }
  if (status === 429) {
    const retryAfter = Math.max(1, Number(parameters.retry_after) || 30)
    throw new TelegramError('rate-limit', `Telegram asked to wait ${retryAfter} s before the next check (429).`, {
      status,
      retryAfter,
    })
  }
  throw new TelegramError('api', `Telegram error ${status}: ${description}`, {
    status,
    migrateTo: parameters.migrate_to_chat_id,
  })
}

// ---------- Links ----------

const TELEGRAM_HOSTS = ['t.me', 'telegram.me', 'telegram.org', 'telegram.dog']
const isTelegramHost = host => TELEGRAM_HOSTS.some(h => host === h || host.endsWith(`.${h}`))

function toUrl(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

// The link without utm_* tracking parameters.
export function stripTracking(value) {
  const url = toUrl(value)
  if (!url) return value
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key)
  }
  return url.toString()
}

// Used only to spot duplicates: no tracking, no www, no trailing slash, no #hash.
export function normalizeUrl(value) {
  if (!value || typeof value !== 'string') return ''
  const url = toUrl(stripTracking(value.trim()))
  if (!url) return ''
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const path = url.pathname.replace(/\/+$/, '')
  return `${host}${path}${url.search}`.toLowerCase()
}

const textOf = msg => msg.text ?? msg.caption ?? ''

// URLs from the text and from url / text_link entities (hidden hyperlinks), in reading order.
export function extractUrls(msg) {
  const text = textOf(msg)
  const entities = msg.entities ?? msg.caption_entities ?? []
  const found = []
  for (const e of entities) {
    if (e.type === 'text_link' && e.url) found.push({ at: e.offset, url: e.url })
    else if (e.type === 'url') found.push({ at: e.offset, url: text.slice(e.offset, e.offset + e.length) })
  }
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) found.push({ at: m.index, url: m[0] })
  found.sort((a, b) => a.at - b.at)
  const seen = new Set()
  const urls = []
  for (const { url } of found) {
    const clean = url.replace(/[.,;:!?'")\]}>]+$/, '')
    const parsed = toUrl(clean)
    const key = parsed && normalizeUrl(parsed.toString())
    if (key && !seen.has(key)) {
      seen.add(key)
      urls.push(parsed.toString())
    }
  }
  return urls
}

// The first link that is not a Telegram link.
export function pickJobUrl(urls) {
  return urls.find(u => !isTelegramHost(toUrl(u).hostname.toLowerCase())) ?? null
}

// ---------- Company and role ----------

const ACRONYMS = new Set([
  'qa', 'qe', 'sdet', 'sde', 'sre', 'ui', 'ux', 'ai', 'ml', 'llm', 'nlp', 'hr', 'it', 'api', 'aws', 'gcp',
  'sql', 'etl', 'bi', 'ci', 'cd', 'uk', 'us', 'usa', 'uae', 'eu', 'emea', 'apac', 'vp', 'pm', 'ba', 'erp',
  'crm', 'saas', 'ii', 'iii', 'iv', 'rpa', 'iot', 'ar', 'vr',
])
const SPECIAL_WORDS = { devops: 'DevOps', ios: 'iOS', javascript: 'JavaScript', typescript: 'TypeScript' }

function titleWord(word) {
  const lower = word.toLowerCase()
  if (SPECIAL_WORDS[lower]) return SPECIAL_WORDS[lower]
  if (ACRONYMS.has(lower)) return lower.toUpperCase()
  if (word !== lower) return word // keep mixed case such as "AcmeCorp"
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

// Numbers and random ids such as 3912345678 or 6eqerJzKu2J66fRXfqb15y.
const isIdLike = token =>
  /^\d{3,}$/.test(token) ||
  (/\d/.test(token) && /[a-z]/i.test(token) && token.length >= 8) ||
  /^[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/i.test(token)

const words = part =>
  part
    .split(/[-_+\s]+/)
    .filter(w => w && !isIdLike(w))
    .map(titleWord)

const isUuid = s => /^[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/i.test(s)

const GENERIC_SEGMENTS = new Set([
  'job', 'jobs', 'career', 'careers', 'view', 'apply', 'en', 'en-us', 'en-gb', 'details', 'opening',
  'openings', 'position', 'positions', 'posting', 'postings', 'p', 'o', 'j', 'careers-home', 'job-details',
])

// Role and company from a link slug, e.g. ".../remote-qa-engineer-in-india-at-accurant-international".
export function fromSlug(link) {
  const url = toUrl(link)
  if (!url) return {}
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  // On boards like jobs.ashbyhq.com/<company>/… the first segment is the company, not the role.
  if (PATH_HOSTS.includes(host)) parts.shift()
  const segments = parts
    .map(s => {
      try {
        return decodeURIComponent(s)
      } catch {
        return s
      }
    })
    // A hyphenated slug may start with an id ("744000165273059--senior-test-engineer"); keep it.
    .filter(s => s && !GENERIC_SEGMENTS.has(s.toLowerCase()) && !isUuid(s) && (/[-_]/.test(s) || !isIdLike(s)))
  const withAt = [...segments].reverse().find(s => /.-at-./i.test(s))
  if (withAt) {
    const i = withAt.toLowerCase().lastIndexOf('-at-')
    const role = words(withAt.slice(0, i)).join(' ')
    const company = words(withAt.slice(i + 4)).join(' ')
    return { role: role || undefined, company: company || undefined }
  }
  const slug = [...segments].reverse().find(s => /[-_]/.test(s) && words(s).length >= 2)
  return slug ? { role: words(slug).join(' ') } : {}
}

// Hiring platforms that put the company in the subdomain or in the first path segment.
const SUBDOMAIN_HOSTS = [
  'freshteam.com', 'breezy.hr', 'recruitee.com', 'bamboohr.com', 'keka.com', 'zohorecruit.com',
  'zohorecruit.in', 'darwinbox.in', 'teamtailor.com', 'personio.de', 'personio.com', 'workable.com',
  'myworkdayjobs.com',
]
const PATH_HOSTS = [
  'jobs.lever.co', 'boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.ashbyhq.com',
  'apply.workable.com', 'jobs.smartrecruiters.com', 'jobs.deel.com',
]
const GENERIC_SUBDOMAINS = new Set(['www', 'jobs', 'careers', 'apply', 'boards', 'job-boards', 'app', 'hire'])

const humanize = name =>
  words(name.replace(/-(team|careers|jobs|hiring|recruitment|hr)$/i, '')).join(' ') || undefined

export function companyFromHost(link) {
  const url = toUrl(link)
  if (!url) return undefined
  const host = url.hostname.toLowerCase()
  if (PATH_HOSTS.includes(host)) {
    const first = url.pathname.split('/').find(Boolean)
    return first ? humanize(decodeURIComponent(first)) : undefined
  }
  const base = SUBDOMAIN_HOSTS.find(b => host.endsWith(`.${b}`))
  if (!base) return undefined
  const sub = host.slice(0, -(base.length + 1)).split('.')[0]
  return GENERIC_SUBDOMAINS.has(sub) ? undefined : humanize(sub)
}

// ---------- Job page titles (production: read by the server function) ----------

const PLATFORM_NAMES = /^(smartrecruiters|workable|lever|greenhouse|ashby|linkedin|indeed|naukri|wellfound|deel|glassdoor)$/i
const CAREERS_TEXT = /\b(careers?|jobs|join (us|our team)|work with us|open (roles|positions))\b/i
const UNUSABLE_TITLE = /^(just a moment|access denied|attention required|sign ?in|log ?in|page not found|not found|404|error|home|loading)/i

const tidy = value => {
  const v = String(value ?? '').replace(/\s+/g, ' ').replace(/[\s,;:|·-]+$/, '').trim().slice(0, 120)
  return v || undefined
}

// Role and company from a job page's <title>, og:title and og:site_name, e.g.
// "Job Application for QA Engineer at Acme", "QA Engineer @ Acme", "QA Engineer - Acme",
// "Acme hiring QA Engineer in Pune | LinkedIn". A careers home page gives the company only.
export function fromPageTitle(page) {
  if (!page) return {}
  const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim()
  const title = clean(page.title)
  const og = clean(page.ogTitle)
  const site = clean(page.siteName)
  const siteCompany = site && !PLATFORM_NAMES.test(site) && !CAREERS_TEXT.test(site) ? site : undefined
  const result = (role, company) => {
    const r = tidy(role)
    const c = tidy(company) ?? tidy(siteCompany)
    return { role: r && r !== c && !UNUSABLE_TITLE.test(r) ? r : undefined, company: c }
  }
  const candidates = [og, title].filter(t => t && !UNUSABLE_TITLE.test(t))

  const greenhouse = title.match(/^Job Application for (.+) at (.+)$/i)
  if (greenhouse) return result(greenhouse[1], greenhouse[2])
  for (const text of candidates) {
    const i = text.lastIndexOf(' @ ')
    if (i > 0) return result(text.slice(0, i), text.slice(i + 3))
  }
  for (const text of candidates) {
    const parts = text.split(/\s+\|\s+/).filter(p => !PLATFORM_NAMES.test(p) && p !== site)
    if (!parts.length) continue
    let role = parts[0]
    const hiring = role.match(/^(.+?) hiring (.+?)(?: in .+)?$/i)
    if (hiring) return result(hiring[2], hiring[1])
    if (siteCompany && role.startsWith(`${siteCompany} `)) role = role.slice(siteCompany.length + 1)
    if (CAREERS_TEXT.test(role)) continue
    const dash = role.lastIndexOf(' - ')
    if (dash > 0 && !siteCompany && parts.length === 1 && role.slice(dash + 3).split(' ').length <= 4) {
      return result(role.slice(0, dash), role.slice(dash + 3))
    }
    return result(role, siteCompany)
  }
  return result(undefined, siteCompany)
}

// "Company: Acme" style lines. A leading emoji or bullet is allowed.
const labelLine = labels =>
  new RegExp(`^[^\\p{L}\\p{N}\\n]*(?:${labels})\\s*(?::|：|\\s[-–—]\\s)\\s*(.+)$`, 'imu')
const COMPANY_LINE = labelLine('company name|company|client')
const ROLE_LINE = labelLine('job title|job role|role|position|designation')
const SALARY_LINE = labelLine('salary')

const cleanValue = value =>
  value
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_`~]/g, '')
    .trim()
    .slice(0, 120)

const lineValue = (regex, text) => {
  const m = text.match(regex)
  const value = m && cleanValue(m[1])
  return value || undefined
}

// "Photo from <name>" and similar captions Telegram adds to forwarded media.
const stripFiller = text =>
  text.replace(/^(?:photo|video|image|picture|file|document|album)\s+from\b[^\n]*?(?=https?:\/\/|\n|$)/gim, '').trim()

// The name of the original sender of a forwarded post, if any.
export function forwardName(msg) {
  const origin = msg.forward_origin
  if (!origin) return ''
  if (origin.type === 'user') {
    return [origin.sender_user?.first_name, origin.sender_user?.last_name].filter(Boolean).join(' ')
  }
  if (origin.type === 'hidden_user') return origin.sender_user_name ?? ''
  if (origin.type === 'chat') return origin.sender_chat?.title ?? ''
  if (origin.type === 'channel') return origin.chat?.title ?? ''
  return ''
}

const hasImage = msg => Boolean(msg.photo?.length) || /^image\//.test(msg.document?.mime_type ?? '')

// A post is a job lead if it has a link, a Company / Role / Job Title line, or an image.
export function isLead(msg) {
  const text = stripFiller(textOf(msg))
  return (
    extractUrls(msg).length > 0 || COMPANY_LINE.test(text) || ROLE_LINE.test(text) || hasImage(msg)
  )
}

// Builds the Wishlist card for a post, or null when the post isn't a job lead.
export function jobFromPost(msg, { linkBase = '' } = {}, today, createId = () => crypto.randomUUID()) {
  if (!isLead(msg)) return null
  const text = stripFiller(textOf(msg))
  const jobLink = pickJobUrl(extractUrls(msg))
  const slug = jobLink ? fromSlug(jobLink) : {}
  const page = fromPageTitle(msg.jobPage) // only through the server function
  const company =
    lineValue(COMPANY_LINE, text) ?? page.company ?? slug.company ?? (jobLink && companyFromHost(jobLink))
  const role = lineValue(ROLE_LINE, text) ?? page.role ?? slug.role
  const messageLink = linkBase ? `${linkBase}/${msg.message_id}` : ''
  const source = forwardName(msg)
  const excerpt = text.slice(0, 200).trim()
  const notes = [`Source: ${source ? `${source} (Telegram)` : 'Telegram channel'}`, excerpt]
    .filter(Boolean)
    .join('\n')
  // Same date and first history entry as a job added from the form.
  const at = new Date(`${today}T00:00:00`).toISOString()
  return {
    id: createId(),
    company: company || NEEDS_DETAILS,
    role: role || NEEDS_DETAILS,
    linkedinUrl: jobLink ? stripTracking(jobLink) : messageLink,
    followUpLink: '',
    followUpSince: '',
    resumeId: '',
    dateApplied: today,
    salary: lineValue(SALARY_LINE, text) ?? '',
    notes,
    status: 'wishlist',
    interviewStage: 'Scheduled',
    history: [{ status: 'wishlist', at }],
    telegramMessageId: msg.message_id,
    telegramSource: source || msg.chat?.title || 'Telegram channel',
    needsDetails: !company || !role,
  }
}

// ---------- Checking ----------

// Telegram cards that still say "Needs details" get the missing field(s) filled when the post
// now gives them (e.g. from the job page title). Text the user has typed is never replaced.
function fillMissingDetails(updates, byMessage, accepted, config, today) {
  const fixes = []
  for (const update of updates) {
    const msg = update.message ?? update.channel_post
    if (!msg || !accepted.has(String(msg.chat?.id))) continue
    const job = byMessage.get(String(msg.message_id))
    if (!job?.needsDetails) continue
    const fresh = jobFromPost(msg, config, today, () => job.id)
    if (!fresh) continue
    const pick = key => (job[key] === NEEDS_DETAILS && fresh[key] !== NEEDS_DETAILS ? fresh[key] : job[key])
    const company = pick('company')
    const role = pick('role')
    if (company === job.company && role === job.role) continue
    const next = { ...job, company, role, needsDetails: [company, role].includes(NEEDS_DETAILS) }
    byMessage.set(String(msg.message_id), next)
    fixes.push(next)
  }
  return fixes
}

const acceptedChats = (chatId, state) => {
  const ids = new Set([String(chatId)])
  if (state?.migratedChatId && String(state.migratedFrom) === String(chatId)) ids.add(String(state.migratedChatId))
  return ids
}

/*
 * Reads new posts and adds a card for each new job lead.
 * For every page of updates: write the cards first, and only then save the new offset,
 * so a failure in between repeats the page (duplicates are skipped) instead of losing it.
 * Through the server function (config.apiUrl) nothing is confirmed on Telegram: the server
 * returns the waiting posts, and the saved offset only marks which ones this browser has seen.
 */
export async function runCheck({ config, token, fetchImpl, readState, getJobs, addJobs, saveState, today, now }) {
  const state = (await readState()) ?? {}
  const accepted = acceptedChats(config.chatId, state)
  const jobs = await getJobs()
  const seenLinks = new Set(jobs.map(j => normalizeUrl(j.linkedinUrl)).filter(Boolean))
  const seenMessages = new Set(
    jobs.filter(j => j.telegramMessageId != null).map(j => String(j.telegramMessageId)),
  )
  const byMessage = new Map(jobs.filter(j => j.needsDetails && j.telegramMessageId != null).map(j => [String(j.telegramMessageId), j]))
  // The saved offset belongs to one chat. After a change of chat (or from before the chat was
  // saved with it), start again: duplicates are skipped by link and message id anyway.
  const sameChat = state.chatId != null && String(state.chatId) === String(config.chatId)
  let offset = sameChat ? state.offset : undefined
  let added = 0
  let updated = 0
  let migratedTo = null
  for (;;) {
    let updates
    try {
      updates = await callApi({
        token,
        method: 'getUpdates',
        params: config.apiUrl
          ? {}
          : { offset, limit: PAGE_SIZE, timeout: 0, allowed_updates: ALLOWED_UPDATES },
        fetchImpl,
        apiUrl: config.apiUrl,
      })
    } catch (error) {
      if (error.migrateTo) {
        migratedTo = String(error.migrateTo)
        await saveState(s => ({ ...s, migratedFrom: config.chatId, migratedChatId: migratedTo }))
      }
      throw error
    }
    if (!Array.isArray(updates) || updates.length === 0) break
    const pageSize = updates.length
    const fixes = fillMissingDetails(updates, byMessage, accepted, config, today)
    updated += fixes.length
    if (offset != null) updates = updates.filter(u => u.update_id >= offset) // already seen
    if (updates.length === 0) {
      if (fixes.length) await addJobs(fixes)
      break
    }

    const newJobs = []
    let pageMigration = null
    for (const update of updates) {
      const msg = update.message ?? update.channel_post // edited posts are ignored
      if (!msg) continue
      const chat = String(msg.chat?.id)
      if (msg.migrate_to_chat_id && accepted.has(chat)) {
        pageMigration = String(msg.migrate_to_chat_id)
        accepted.add(pageMigration)
        continue
      }
      if (msg.migrate_from_chat_id && accepted.has(String(msg.migrate_from_chat_id))) {
        pageMigration = chat
        accepted.add(chat)
        continue
      }
      if (!accepted.has(chat)) continue
      const job = jobFromPost(msg, config, today)
      if (!job) continue
      const link = normalizeUrl(job.linkedinUrl)
      if (link ? seenLinks.has(link) : seenMessages.has(String(job.telegramMessageId))) continue
      if (link) seenLinks.add(link)
      seenMessages.add(String(job.telegramMessageId))
      newJobs.push(job)
    }

    const nextOffset = Math.max(...updates.map(u => u.update_id)) + 1
    if (newJobs.length || fixes.length) await addJobs([...fixes, ...newJobs])
    await saveState(s => ({
      ...s,
      chatId: String(config.chatId),
      offset: nextOffset,
      added: (s?.added ?? 0) + newJobs.length,
      ...(pageMigration && { migratedFrom: config.chatId, migratedChatId: pageMigration }),
    }))
    offset = nextOffset
    added += newJobs.length
    if (pageMigration) migratedTo = pageMigration
    // The server function can't page without confirming posts, so it is read once.
    if (pageSize < PAGE_SIZE || config.apiUrl) break
  }
  await saveState(s => ({ ...s, lastChecked: now() }))
  return { added, updated, migratedTo }
}

// Chats the bot has seen recently, for "Detect chat". Sends no offset, so nothing is
// confirmed or consumed, and nothing is turned into a card.
export async function detectChats({ token, fetchImpl }) {
  const updates = await callApi({
    token,
    method: 'getUpdates',
    params: { limit: PAGE_SIZE, timeout: 0, allowed_updates: ALLOWED_UPDATES },
    fetchImpl,
  })
  const chats = new Map()
  for (const update of updates ?? []) {
    const msg =
      update.message ?? update.channel_post ?? update.edited_message ?? update.edited_channel_post
    const chat = msg?.chat ?? update.my_chat_member?.chat
    if (chat && !chats.has(String(chat.id))) {
      chats.set(String(chat.id), {
        id: String(chat.id),
        title: chat.title || chat.username || [chat.first_name, chat.last_name].filter(Boolean).join(' '),
        type: chat.type,
      })
    }
  }
  return [...chats.values()]
}

export const deleteWebhook = ({ token, fetchImpl }) => callApi({ token, method: 'deleteWebhook', fetchImpl })

// ---------- One tab at a time ----------

// Decides the lease used when the Web Locks API isn't available.
export function nextLease(lease, owner, nowMs) {
  if (lease && lease.owner !== owner && lease.until > nowMs) return { lease, mine: false }
  return { lease: { owner, until: nowMs + LEASE_MS }, mine: true }
}

/*
 * Runs task in one tab only. With the Web Locks API, a tab that can't get the lock at once
 * skips; without it, a timestamped lease in the settings store does the same job.
 * updateLease(change) must apply change(current) in one transaction and return the result.
 */
export async function exclusive(task, { locks, updateLease, owner, now = Date.now }) {
  if (locks?.request) {
    return locks.request(LOCK_NAME, { ifAvailable: true }, lock => (lock ? task() : SKIPPED))
  }
  let mine = false
  await updateLease(current => {
    const decision = nextLease(current, owner, now())
    mine = decision.mine
    return decision.lease
  })
  if (!mine) return SKIPPED
  try {
    return await task()
  } finally {
    await updateLease(current => (current?.owner === owner ? null : current))
  }
}
