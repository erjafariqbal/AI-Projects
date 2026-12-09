// Vercel server function: lets the live Job Tracker read Telegram job posts without the bot
// token ever reaching the browser. TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are server-only
// environment variables (no VITE_ prefix, so they are never put into the page).
//
// Read-only on purpose: it never sends an offset, so it never confirms or deletes posts on
// Telegram, and the address can be public. It returns only posts from the configured chat,
// and only the fields the app reads.
//
// For each post with a job link it also reads that page's title (title, og:title,
// og:site_name), so the app can fill in Role and Company. The links come only from the
// configured channel, never from the request.
import { ALLOWED_UPDATES, PAGE_SIZE, extractUrls, pickJobUrl, redact, stripTracking } from '../src/telegram.js'

const PAGE_TIMEOUT_MS = 4000
const PAGE_MAX_BYTES = 400000
const PAGE_LIMIT = 50 // pages read per call
const PAGE_PARALLEL = 8

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// No pages on this machine or private networks.
export function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host.includes(':')) return true // IPv6 literal
  const ip = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (!ip) return false
  const [a, b] = [Number(ip[1]), Number(ip[2])]
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
}

const decode = text =>
  String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

function metaContent(html, name) {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]
    if (key?.toLowerCase() === name) return decode(tag.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i)?.slice(1).find(v => v != null))
  }
  return ''
}

export function parseHead(html) {
  const page = {
    title: decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]).slice(0, 300),
    ogTitle: metaContent(html, 'og:title').slice(0, 300),
    siteName: metaContent(html, 'og:site_name').slice(0, 120),
  }
  return page.title || page.ogTitle || page.siteName ? page : undefined
}

async function readLimited(response, limit) {
  const reader = response.body?.getReader?.()
  if (!reader) return (await response.text()).slice(0, limit)
  const chunks = []
  let size = 0
  while (size < limit) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  reader.cancel().catch(() => {})
  return new TextDecoder().decode(Buffer.concat(chunks.map(c => Buffer.from(c))).subarray(0, limit))
}

// The job page's title, or undefined when it can't be read quickly.
export async function readJobPage(link, fetchImpl) {
  try {
    const url = new URL(link)
    if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname)) return undefined
    const response = await fetchImpl(url.toString(), {
      redirect: 'follow',
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; JobTrackerLinkPreview/1.0)', accept: 'text/html' },
    })
    const type = response.headers?.get?.('content-type') ?? ''
    if (!response.ok || !/html/i.test(type)) return undefined
    return parseHead(await readLimited(response, PAGE_MAX_BYTES))
  } catch {
    return undefined
  }
}

// Adds jobPage to posts that have a job link (a few pages at a time).
async function addJobPages(updates, fetchImpl) {
  const posts = updates
    .map(u => u.message ?? u.channel_post)
    .filter(Boolean)
    .map(msg => ({ msg, link: pickJobUrl(extractUrls(msg)) }))
    .filter(p => p.link)
    .map(p => ({ ...p, link: stripTracking(p.link) })) // no utm_* tracking
    .slice(0, PAGE_LIMIT)
  for (let i = 0; i < posts.length; i += PAGE_PARALLEL) {
    await Promise.all(
      posts.slice(i, i + PAGE_PARALLEL).map(async p => {
        const page = await readJobPage(p.link, fetchImpl)
        if (page) p.msg.jobPage = page
      }),
    )
  }
  return updates
}

// Only what the app needs to build a card.
function trimPost(msg) {
  return {
    message_id: msg.message_id,
    chat: { id: msg.chat?.id, type: msg.chat?.type, title: msg.chat?.title },
    text: msg.text,
    caption: msg.caption,
    entities: msg.entities,
    caption_entities: msg.caption_entities,
    photo: msg.photo?.length ? [{}] : undefined,
    document: msg.document ? { mime_type: msg.document.mime_type } : undefined,
    forward_origin: msg.forward_origin && {
      type: msg.forward_origin.type,
      sender_user: msg.forward_origin.sender_user && {
        first_name: msg.forward_origin.sender_user.first_name,
        last_name: msg.forward_origin.sender_user.last_name,
      },
      sender_user_name: msg.forward_origin.sender_user_name,
      sender_chat: msg.forward_origin.sender_chat && { title: msg.forward_origin.sender_chat.title },
      chat: msg.forward_origin.chat && { title: msg.forward_origin.chat.title },
    },
    migrate_to_chat_id: msg.migrate_to_chat_id,
    migrate_from_chat_id: msg.migrate_from_chat_id,
  }
}

// Posts from other chats, edited posts and other update types keep only their update_id,
// so the browser can still move past them.
export function filterUpdates(updates, chatId) {
  return updates.map(update => {
    const kind = update.message ? 'message' : update.channel_post ? 'channel_post' : null
    const msg = kind && update[kind]
    const fromChat = msg && (String(msg.chat?.id) === chatId || String(msg.migrate_from_chat_id) === chatId)
    return fromChat ? { update_id: update.update_id, [kind]: trimPost(msg) } : { update_id: update.update_id }
  })
}

export default async function handler(req, res, { fetchImpl = fetch, pageFetch = fetchImpl, retryDelay = 700 } = {}) {
  res.setHeader('Cache-Control', 'no-store')
  const token = process.env.TELEGRAM_BOT_TOKEN
  const chatId = String(process.env.TELEGRAM_CHAT_ID ?? '').trim()
  const fail = (status, description, parameters) =>
    res.status(status).json({ ok: false, error_code: status, description, ...(parameters && { parameters }) })

  if (req.method !== 'GET') return fail(405, 'Only GET is allowed.')
  if (!token || !chatId) return fail(503, 'Telegram is not set up on the server.')
  if ((req.query?.method ?? 'getUpdates') !== 'getUpdates') return fail(400, 'Only reading posts is allowed.')

  const query = new URLSearchParams({
    limit: String(PAGE_SIZE),
    timeout: '0',
    allowed_updates: JSON.stringify(ALLOWED_UPDATES),
  })
  const url = `https://api.telegram.org/bot${token}/getUpdates?${query}`
  // How many posts Telegram is holding (read-only; works when no webhook is set).
  const waiting = async () => {
    try {
      const info = await (await fetchImpl(`https://api.telegram.org/bot${token}/getWebhookInfo`)).json()
      return info?.ok ? Number(info.result?.pending_update_count) : null
    } catch {
      return null
    }
  }
  // A short, slightly random wait, so callers that collided don't collide again.
  const pause = () => sleep(retryDelay * (1 + Math.random()))

  for (let attempt = 0; ; attempt += 1) {
    let body
    try {
      body = await (await fetchImpl(url)).json()
    } catch {
      return fail(502, 'The server can’t reach Telegram.')
    }
    if (body?.ok) {
      const updates = body.result ?? []
      // When two requests reach Telegram at the same moment, the others get only the oldest
      // post. If fewer posts came back than Telegram is holding, read again.
      if (updates.length < PAGE_SIZE && attempt < 2) {
        const pending = await waiting()
        if (pending != null && pending > updates.length) {
          await pause()
          continue
        }
      }
      const result = await addJobPages(filterUpdates(updates, chatId), pageFetch)
      return res.status(200).json({ ok: true, result })
    }
    const status = Number(body?.error_code) || 502
    // Two readers at the same moment (e.g. two devices): wait and try again.
    if (status === 409 && !/webhook/i.test(body?.description ?? '') && attempt < 2) {
      await pause()
      continue
    }
    const parameters = body?.parameters && {
      retry_after: body.parameters.retry_after,
      migrate_to_chat_id: body.parameters.migrate_to_chat_id,
    }
    return fail(status, redact(body?.description || 'Telegram error', token), parameters)
  }
}
