// Telegram leads: logic tests with a mocked fetch. Run with `npm test` (Node's built-in runner).
// The token below is fake; no request leaves this process.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SKIPPED,
  callApi,
  detectChats,
  exclusive,
  jobFromPost,
  readConfig,
  redact,
  runCheck,
} from '../src/telegram.js'
import { registerHooks } from 'node:module'

// The app's own files import without extensions (Vite allows it); let Node do the same.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (error) {
      if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) return next(`${specifier}.js`, context)
      throw error
    }
  },
})
const { isValidJob } = await import('../src/jobUtils.js')

const TOKEN = '123456789:AAFakeTokenForTestsOnly_abcdefghijklmnop'
const CHAT = '-1003589081553'
const config = { chatId: CHAT, linkBase: 'https://t.me/c/3589081553' }
const TODAY = '2026-12-05'
const SAMPLE =
  'Photo from chirag https://jobs.workable.com/view/6eqerJzKu2J66fRXfqb15y/remote-qa-engineer-in-india-at-accurant-international'

const post = (id, fields = {}) => ({ message_id: id, chat: { id: Number(CHAT), type: 'channel', title: 'Leads' }, ...fields })
const channelUpdate = (updateId, msg) => ({ update_id: updateId, channel_post: msg })

// A fake Telegram server. handler(method, params) returns { status, body } or throws.
function mockFetch(handler) {
  const calls = []
  const fetchImpl = async url => {
    const u = new URL(url)
    const method = u.pathname.split('/').pop()
    const params = Object.fromEntries(u.searchParams)
    calls.push({ url, method, params })
    const { status = 200, body } = await handler(method, params, calls.length)
    return { ok: status >= 200 && status < 300, status, json: async () => body }
  }
  return { fetchImpl, calls }
}

// getUpdates that serves `all` updates, honouring offset and limit like Telegram.
const serveUpdates = all => (method, params) => {
  const offset = Number(params.offset ?? 0)
  const limit = Number(params.limit ?? 100)
  return { body: { ok: true, result: all.filter(u => u.update_id >= offset).slice(0, limit) } }
}

// An in-memory app: jobs plus the settings value the check keeps.
function memoryApp(jobs = [], state = {}) {
  const app = { jobs: [...jobs], state: { ...state }, events: [] }
  app.deps = {
    config,
    token: TOKEN,
    readState: async () => app.state,
    getJobs: async () => app.jobs,
    addJobs: async list => {
      app.events.push('addJobs')
      // Like IndexedDB put: a card with the same id is replaced.
      for (const job of list) {
        const i = app.jobs.findIndex(j => j.id === job.id)
        if (i >= 0) app.jobs[i] = job
        else app.jobs.push(job)
      }
    },
    saveState: async change => {
      app.events.push('saveState')
      app.state = change(app.state)
    },
    today: TODAY,
    now: () => '2026-12-05T10:00:00.000Z',
  }
  return app
}

const assertNoToken = text => {
  assert.ok(!String(text).includes(TOKEN), 'token must not appear')
  assert.ok(!String(text).includes('AAFakeToken'), 'token must not appear')
}

// ---------- API errors ----------

test('401 is reported as a rejected token, with no token in the message', async () => {
  const { fetchImpl } = mockFetch(() => ({ status: 401, body: { ok: false, error_code: 401, description: 'Unauthorized' } }))
  const app = memoryApp()
  await assert.rejects(runCheck({ ...app.deps, fetchImpl }), e => {
    assert.equal(e.kind, 'unauthorized')
    assertNoToken(e.message)
    return true
  })
  assert.equal(app.state.offset, undefined)
})

test('409 webhook conflict offers deleteWebhook; another poller does not', async () => {
  const webhook = mockFetch(() => ({
    status: 409,
    body: { ok: false, error_code: 409, description: "Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first" },
  }))
  await assert.rejects(runCheck({ ...memoryApp().deps, fetchImpl: webhook.fetchImpl }), e => e.kind === 'conflict' && e.webhook === true)
  assert.ok(!webhook.calls.some(c => c.method === 'deleteWebhook'), 'never deletes the webhook by itself')

  const other = mockFetch(() => ({
    status: 409,
    body: { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request' },
  }))
  await assert.rejects(runCheck({ ...memoryApp().deps, fetchImpl: other.fetchImpl }), e => e.kind === 'conflict' && e.webhook === false)
})

test('429 carries retry_after', async () => {
  const { fetchImpl } = mockFetch(() => ({
    status: 429,
    body: { ok: false, error_code: 429, description: 'Too Many Requests: retry after 17', parameters: { retry_after: 17 } },
  }))
  await assert.rejects(runCheck({ ...memoryApp().deps, fetchImpl }), e => e.kind === 'rate-limit' && e.retryAfter === 17)
})

test('empty result adds nothing, keeps the offset and records the check time', async () => {
  const { fetchImpl, calls } = mockFetch(() => ({ body: { ok: true, result: [] } }))
  const app = memoryApp([], { chatId: CHAT, offset: 50, added: 3 })
  const result = await runCheck({ ...app.deps, fetchImpl })
  assert.equal(result.added, 0)
  assert.equal(app.state.offset, 50)
  assert.equal(app.state.lastChecked, '2026-12-05T10:00:00.000Z')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].params.offset, '50')
  assert.deepEqual(JSON.parse(calls[0].params.allowed_updates), ['message', 'channel_post'])
  assert.ok(!app.events.includes('addJobs'))
})

test('network error is reported without the token (even if the error text holds the URL)', async () => {
  const fetchImpl = async url => {
    throw new TypeError(`Failed to fetch ${url}`)
  }
  await assert.rejects(runCheck({ ...memoryApp().deps, fetchImpl }), e => {
    assert.equal(e.kind, 'network')
    assertNoToken(e.message)
    assert.match(e.message, /\/bot\*\*\*\//)
    return true
  })
})

test('migrate_to_chat_id: the new supergroup id is saved and its posts are read', async () => {
  const NEW = '-1009999999999'
  const all = [
    { update_id: 1, message: { message_id: 1, chat: { id: Number(CHAT), type: 'group' }, migrate_to_chat_id: Number(NEW) } },
    { update_id: 2, message: { message_id: 1, chat: { id: Number(NEW), type: 'supergroup' }, migrate_from_chat_id: Number(CHAT) } },
    { update_id: 3, message: { message_id: 2, chat: { id: Number(NEW), type: 'supergroup' }, text: 'https://jobs.lever.co/acme/123-abc' } },
  ]
  const { fetchImpl } = mockFetch(serveUpdates(all))
  const app = memoryApp()
  const result = await runCheck({ ...app.deps, fetchImpl })
  assert.equal(result.migratedTo, NEW)
  assert.equal(app.state.migratedChatId, NEW)
  assert.equal(app.jobs.length, 1)
  assert.equal(app.jobs[0].company, 'Acme')

  // An API error that carries migrate_to_chat_id is saved too.
  const failing = mockFetch(() => ({
    status: 400,
    body: { ok: false, error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: Number(NEW) } },
  }))
  const app2 = memoryApp()
  await assert.rejects(runCheck({ ...app2.deps, fetchImpl: failing.fetchImpl }))
  assert.equal(app2.state.migratedChatId, NEW)
})

test('channel_post is handled exactly like message; other chats and plain chat are ignored', async () => {
  const all = [
    { update_id: 10, message: post(1, { text: 'https://boards.greenhouse.io/acme/jobs/123' }) },
    channelUpdate(11, post(2, { text: 'https://jobs.lever.co/globex/abc-123' })),
    channelUpdate(12, { message_id: 3, chat: { id: -100111, type: 'channel' }, text: 'https://jobs.lever.co/other/1' }),
    channelUpdate(13, post(4, { text: 'Good morning everyone!' })),
  ]
  const { fetchImpl } = mockFetch(serveUpdates(all))
  const app = memoryApp()
  await runCheck({ ...app.deps, fetchImpl })
  assert.deepEqual(app.jobs.map(j => j.company).sort(), ['Acme', 'Globex'])
  assert.equal(app.state.offset, 14)
})

test('a backlog of more than 100 updates is read in full', async () => {
  const all = Array.from({ length: 230 }, (_, i) =>
    channelUpdate(1000 + i, post(i + 1, { text: `Role: QA ${i}\nCompany: Co ${i}` })),
  )
  const { fetchImpl, calls } = mockFetch(serveUpdates(all))
  const app = memoryApp()
  const result = await runCheck({ ...app.deps, fetchImpl })
  assert.equal(result.added, 230)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.map(c => c.params.offset), [undefined, '1100', '1200'])
  assert.ok(calls.every(c => c.params.limit === '100'))
  assert.equal(app.state.offset, 1230)
  assert.equal(app.state.added, 230)
})

test('the offset is saved only after the cards are written', async () => {
  const all = [channelUpdate(5, post(1, { text: SAMPLE })), channelUpdate(6, post(2, { text: 'Company: Initech\nRole: SDET' }))]
  const { fetchImpl } = mockFetch(serveUpdates(all))
  const app = memoryApp([], { chatId: CHAT, offset: 5 })
  app.deps.addJobs = async () => {
    app.events.push('addJobs')
    throw new Error('IndexedDB write failed')
  }
  await assert.rejects(runCheck({ ...app.deps, fetchImpl }), /IndexedDB write failed/)
  assert.equal(app.state.offset, 5, 'offset not moved when the write failed')
  assert.deepEqual(app.events, ['addJobs'])

  // Next check: the same updates come back and are added once.
  const ok = memoryApp([], { chatId: CHAT, offset: 5 })
  await runCheck({ ...ok.deps, fetchImpl })
  assert.deepEqual(ok.events.slice(0, 2), ['addJobs', 'saveState'])
  assert.equal(ok.jobs.length, 2)
  assert.equal(ok.state.offset, 7)
})

// ---------- Parsing ----------

test('sample Workable caption becomes the expected Wishlist card', () => {
  const job = jobFromPost(post(77, { caption: SAMPLE, photo: [{ file_id: 'x' }] }), config, TODAY, () => 'id-1')
  assert.equal(job.role, 'Remote QA Engineer In India')
  assert.equal(job.company, 'Accurant International')
  assert.equal(
    job.linkedinUrl,
    'https://jobs.workable.com/view/6eqerJzKu2J66fRXfqb15y/remote-qa-engineer-in-india-at-accurant-international',
  )
  assert.equal(job.followUpLink, '')
  assert.equal(job.followUpSince, '')
  assert.equal(job.status, 'wishlist')
  assert.equal(job.resumeId, '')
  assert.equal(job.salary, '')
  assert.equal(job.dateApplied, TODAY)
  assert.deepEqual(job.history, [{ status: 'wishlist', at: new Date(`${TODAY}T00:00:00`).toISOString() }])
  assert.equal(job.needsDetails, false)
  assert.equal(job.telegramMessageId, 77)
  assert.ok(job.notes.startsWith('Source: Telegram channel'))
  assert.ok(!/photo from/i.test(job.notes), 'filler caption dropped')
  assert.ok(isValidJob(job))
})

test('image-only post gets "Needs details" and the t.me message link', () => {
  const job = jobFromPost(post(42, { photo: [{ file_id: 'x' }] }), config, TODAY)
  assert.equal(job.company, 'Needs details')
  assert.equal(job.role, 'Needs details')
  assert.equal(job.linkedinUrl, 'https://t.me/c/3589081553/42')
  assert.equal(job.needsDetails, true)
  assert.equal(job.notes, 'Source: Telegram channel')
})

test('hidden hyperlink (text_link) is found; several URLs give one card with the first job link', () => {
  const hidden = jobFromPost(
    post(1, { text: 'Apply here', entities: [{ type: 'text_link', offset: 0, length: 10, url: 'https://jobs.lever.co/acme/1a2b3c4d-qa' }] }),
    config,
    TODAY,
  )
  assert.equal(hidden.linkedinUrl, 'https://jobs.lever.co/acme/1a2b3c4d-qa')
  assert.equal(hidden.company, 'Acme')

  const text = 'Join https://t.me/somechannel then apply https://boards.greenhouse.io/globex/jobs/55?utm_source=tg&gh_src=1 or https://jobs.lever.co/acme/1'
  const many = jobFromPost(post(2, { text }), config, TODAY)
  assert.equal(many.linkedinUrl, 'https://boards.greenhouse.io/globex/jobs/55?gh_src=1', 'first job link, utm stripped')
  assert.equal(many.company, 'Globex')
})

test('Company / Role / Salary lines win over the link; forward_origin names the source', () => {
  const job = jobFromPost(
    post(3, {
      text: '🏢 Company: Initech\n💼 Job Title: *Senior SDET*\nSalary: ₹25-30 LPA\nhttps://remotestar-team.freshteam.com/jobs/abc123/lead-qa',
      forward_origin: { type: 'channel', chat: { title: 'QA Jobs India' } },
    }),
    config,
    TODAY,
  )
  assert.equal(job.company, 'Initech')
  assert.equal(job.role, 'Senior SDET')
  assert.equal(job.salary, '₹25-30 LPA')
  assert.equal(job.telegramSource, 'QA Jobs India')
  assert.ok(job.notes.startsWith('Source: QA Jobs India (Telegram)'))

  const fresh = jobFromPost(post(4, { text: 'https://remotestar-team.freshteam.com/jobs/abc123XYZ9/lead-qa-engineer' }), config, TODAY)
  assert.equal(fresh.company, 'Remotestar', 'company from the platform subdomain')
  assert.equal(fresh.role, 'Lead QA Engineer')
})

test('plain chat messages are not leads', () => {
  assert.equal(jobFromPost(post(5, { text: 'Thanks all, see you tomorrow' }), config, TODAY), null)
})

test('edited posts are ignored', async () => {
  const all = [
    { update_id: 1, edited_channel_post: post(1, { text: 'https://jobs.lever.co/acme/1' }) },
    { update_id: 2, edited_message: post(2, { text: 'https://jobs.lever.co/acme/2' }) },
  ]
  const { fetchImpl } = mockFetch(serveUpdates(all))
  const app = memoryApp()
  await runCheck({ ...app.deps, fetchImpl })
  assert.equal(app.jobs.length, 0)
  assert.equal(app.state.offset, 3)
})

test('duplicates: same link (utm or not) and same message without a link are skipped', async () => {
  const existing = { ...jobFromPost(post(1, { text: SAMPLE }), config, TODAY), linkedinUrl: `${SAMPLE.split(' ').pop()}?utm_source=telegram` }
  const imageOnly = jobFromPost(post(9, { photo: [{}] }), { chatId: CHAT }, TODAY) // stored without a link
  const all = [
    channelUpdate(1, post(2, { text: `www ${SAMPLE.split(' ').pop()}/` })),
    channelUpdate(2, post(9, { photo: [{}] })),
    channelUpdate(3, post(10, { text: 'https://jobs.lever.co/acme/1' })),
    channelUpdate(4, post(11, { text: 'again https://jobs.lever.co/acme/1#apply' })),
  ]
  const { fetchImpl } = mockFetch(serveUpdates(all))
  const app = memoryApp([existing, imageOnly])
  app.deps.config = { chatId: CHAT } // no link base, so the image post has no link
  const result = await runCheck({ ...app.deps, fetchImpl })
  assert.equal(result.added, 1)
  assert.equal(app.jobs.length, 3)
})

// ---------- Detect chat ----------

test('Detect chat sends no offset and changes nothing', async () => {
  const all = [channelUpdate(7, post(1, { text: 'hi' })), { update_id: 8, my_chat_member: { chat: { id: -100222, title: 'Other', type: 'channel' } } }]
  const { fetchImpl, calls } = mockFetch(serveUpdates(all))
  const chats = await detectChats({ token: TOKEN, fetchImpl })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].params.offset, undefined)
  assert.deepEqual(chats.map(c => c.id), [CHAT, '-100222'])
})

// ---------- One tab at a time ----------

// A Web Locks stand-in: ifAvailable gets null while the lock is held.
function fakeLocks() {
  let held = false
  return {
    request: async (name, options, callback) => {
      if (held && options.ifAvailable) return callback(null)
      held = true
      try {
        return await callback({ name })
      } finally {
        held = false
      }
    },
  }
}

test('two tabs: the second skips, and Telegram never sees two polls at once (no 409)', async () => {
  let inFlight = 0
  let conflicts = 0
  const { fetchImpl, calls } = mockFetch(async () => {
    inFlight += 1
    if (inFlight > 1) conflicts += 1
    await new Promise(r => setTimeout(r, 20))
    inFlight -= 1
    return conflicts ? { status: 409, body: { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request' } } : { body: { ok: true, result: [] } }
  })
  const locks = fakeLocks()
  const tabA = memoryApp()
  const tabB = memoryApp()
  const run = app => exclusive(() => runCheck({ ...app.deps, fetchImpl }), { locks, owner: 'x' })
  const [a, b] = await Promise.all([run(tabA), run(tabB)])
  assert.equal(conflicts, 0)
  assert.equal(calls.length, 1)
  assert.deepEqual([a === SKIPPED, b === SKIPPED].sort(), [false, true])
})

test('without Web Locks, a timestamped lease keeps the second tab out until it expires', async () => {
  let lease = null
  const updateLease = async change => (lease = change(lease))
  let clock = 1000
  const now = () => clock
  let tasks = 0
  let releaseFirst
  const first = exclusive(() => new Promise(r => { tasks += 1; releaseFirst = r }), { updateLease, owner: 'A', now })
  await new Promise(r => setTimeout(r))
  assert.equal(await exclusive(async () => { tasks += 1 }, { updateLease, owner: 'B', now }), SKIPPED)
  releaseFirst('done')
  assert.equal(await first, 'done')
  assert.equal(lease, null, 'lease released')

  lease = { owner: 'A', until: 500 } // a tab that closed without releasing
  assert.equal(await exclusive(async () => { tasks += 1; return 'ran' }, { updateLease, owner: 'B', now }), 'ran')
  assert.equal(tasks, 2)
})

// ---------- Config and redaction ----------

test('config: missing values leave the feature off; auto-check defaults to 15', () => {
  const empty = readConfig({})
  assert.equal(empty.token, '')
  assert.equal(empty.chatId, '')
  assert.equal(empty.defaultMinutes, 15)
  assert.equal(readConfig({ VITE_TELEGRAM_AUTO_CHECK_MINUTES: '30' }).defaultMinutes, 30)
  assert.equal(readConfig({ VITE_TELEGRAM_AUTO_CHECK_MINUTES: '0' }).defaultMinutes, 0)
  assert.equal(readConfig({ VITE_TELEGRAM_LINK_BASE: 'https://t.me/c/1/' }).linkBase, 'https://t.me/c/1')
})

test('redact removes the token everywhere', () => {
  const text = `GET https://api.telegram.org/bot${TOKEN}/getUpdates failed; token ${TOKEN}`
  const out = redact(text, TOKEN)
  assertNoToken(out)
  assert.ok(out.includes('/bot***/'))
  assertNoToken(redact(`https://api.telegram.org/bot${TOKEN}/getMe`)) // even without knowing the token
})

test('API errors never contain the token', async () => {
  const { fetchImpl } = mockFetch(() => ({ status: 400, body: { ok: false, error_code: 400, description: `bad request for /bot${TOKEN}/x` } }))
  await assert.rejects(callApi({ token: TOKEN, method: 'getUpdates', fetchImpl }), e => {
    assertNoToken(e.message)
    return true
  })
})

test('old jobs and Telegram jobs both pass the import check', () => {
  const old = { id: 'a', company: 'Acme', role: 'QA', dateApplied: TODAY, status: 'applied', history: [] }
  assert.ok(isValidJob(old))
  assert.ok(isValidJob(jobFromPost(post(1, { photo: [{}] }), config, TODAY)))
})

// ---------- Production: the server function (api/telegram.js) ----------

const { default: telegramFunction, filterUpdates } = await import('../api/telegram.js')

function fakeRes() {
  const res = { statusCode: 0, headers: {}, body: null }
  res.setHeader = (k, v) => (res.headers[k] = v)
  res.status = code => ((res.statusCode = code), res)
  res.json = body => ((res.body = body), res)
  return res
}

const noPages = async () => {
  throw new Error('no page reads in this test')
}

async function callFunction({ query = { method: 'getUpdates' }, method = 'GET', env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT }, fetchImpl, pageFetch = noPages }) {
  const saved = { ...process.env }
  Object.assign(process.env, env)
  for (const key of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID']) if (!(key in env)) delete process.env[key]
  try {
    const res = fakeRes()
    await telegramFunction({ method, query }, res, { fetchImpl, pageFetch, retryDelay: 1 })
    return res
  } finally {
    process.env = saved
  }
}

test('server function: reads without an offset, returns only this chat, trimmed', async () => {
  const all = [
    channelUpdate(5, post(1, { caption: SAMPLE, photo: [{ file_id: 'secret-file-id', file_size: 9 }], author_signature: 'X' })),
    channelUpdate(6, { message_id: 2, chat: { id: -100999, type: 'channel', title: 'Other' }, text: 'https://jobs.lever.co/other/1' }),
    { update_id: 7, edited_channel_post: post(1, { text: 'edited' }) },
  ]
  const { fetchImpl, calls } = mockFetch(serveUpdates(all))
  const res = await callFunction({ fetchImpl })
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.equal(calls.filter(c => c.method === 'getUpdates').length, 1)
  assert.equal(calls[0].params.offset, undefined, 'never confirms posts')
  assert.deepEqual(res.body.result.map(u => u.update_id), [5, 6, 7])
  assert.equal(res.body.result[0].channel_post.caption, SAMPLE)
  assert.deepEqual(res.body.result[0].channel_post.photo, [{}])
  assert.ok(!JSON.stringify(res.body).includes('secret-file-id'))
  assert.ok(!JSON.stringify(res.body).includes('author_signature'))
  assert.deepEqual(res.body.result[1], { update_id: 6 }, 'other chat: id only')
  assert.deepEqual(res.body.result[2], { update_id: 7 }, 'edited post: id only')
})

test('server function: only GET getUpdates; not set up → 503; errors carry no token', async () => {
  const { fetchImpl, calls } = mockFetch(serveUpdates([]))
  assert.equal((await callFunction({ fetchImpl, method: 'POST' })).statusCode, 405)
  assert.equal((await callFunction({ fetchImpl, query: { method: 'deleteWebhook' } })).statusCode, 400)
  assert.equal((await callFunction({ fetchImpl, query: { method: 'sendMessage' } })).statusCode, 400)
  assert.equal((await callFunction({ fetchImpl, env: {} })).statusCode, 503)
  assert.equal(calls.length, 0)

  const bad = mockFetch(() => ({ status: 400, body: { ok: false, error_code: 400, description: `oops /bot${TOKEN}/getUpdates` } }))
  const res = await callFunction({ fetchImpl: bad.fetchImpl })
  assert.equal(res.statusCode, 400)
  assertNoToken(JSON.stringify(res.body))

  const down = await callFunction({ fetchImpl: async url => { throw new Error(`failed ${url}`) } })
  assert.equal(down.statusCode, 502)
  assertNoToken(JSON.stringify(down.body))
})

test('server function: 409 from two readers is retried; 429 passes retry_after', async () => {
  const flaky = mockFetch((m, p, n) => (m === 'getWebhookInfo' ? { body: { ok: true, result: { pending_update_count: 0 } } } : n === 1 ? { status: 409, body: { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request' } } : { body: { ok: true, result: [] } }))
  const res = await callFunction({ fetchImpl: flaky.fetchImpl })
  assert.equal(res.statusCode, 200)
  assert.equal(flaky.calls.filter(c => c.method === 'getUpdates').length, 2)

  const limited = mockFetch(() => ({ status: 429, body: { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 9 } } }))
  const r429 = await callFunction({ fetchImpl: limited.fetchImpl })
  assert.equal(r429.statusCode, 429)
  assert.equal(r429.body.parameters.retry_after, 9)
})

test('app through the server function: same cards, no token, seen posts skipped, one request', async () => {
  const all = [
    channelUpdate(5, post(1, { caption: SAMPLE, photo: [{ file_id: 'x' }] })),
    channelUpdate(6, post(2, { photo: [{}] })),
  ]
  // The browser calls /api/telegram; that calls the fake Telegram.
  const telegram = mockFetch(serveUpdates(all))
  const browserCalls = []
  const viaServer = async url => {
    browserCalls.push(url)
    const u = new URL(url, 'https://app.example')
    const res = fakeRes()
    const saved = { ...process.env }
    Object.assign(process.env, { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT })
    try {
      await telegramFunction({ method: 'GET', query: Object.fromEntries(u.searchParams) }, res, { fetchImpl: telegram.fetchImpl, pageFetch: noPages, retryDelay: 1 })
    } finally {
      process.env = saved
    }
    return { ok: res.statusCode === 200, status: res.statusCode, json: async () => res.body }
  }
  const proxyConfig = { ...config, apiUrl: '/api/telegram' }
  const app = memoryApp()
  app.deps.config = proxyConfig
  const result = await runCheck({ ...app.deps, token: '', fetchImpl: viaServer })
  assert.equal(result.added, 2)
  assert.equal(browserCalls.length, 1)
  assert.equal(browserCalls[0], '/api/telegram?method=getUpdates')
  assert.equal(app.jobs[0].company, 'Accurant International')
  assert.equal(app.jobs[1].company, 'Needs details')
  assert.equal(app.state.offset, 7)

  // Next check: Telegram still holds the same posts (nothing was confirmed); none are added again.
  const again = await runCheck({ ...app.deps, token: '', fetchImpl: viaServer })
  assert.equal(again.added, 0)
  assert.equal(app.jobs.length, 2)
  assert.ok(telegram.calls.every(c => c.params.offset === undefined))

  // A full page through the server is read once, not looped.
  const full = Array.from({ length: 100 }, (_, i) => channelUpdate(100 + i, post(i + 10, { text: `Company: C${i}\nRole: R` })))
  const fullTelegram = mockFetch(serveUpdates(full))
  let hits = 0
  const fullServer = async url => {
    hits += 1
    const u = new URL(url, 'https://app.example')
    const res = fakeRes()
    const saved = { ...process.env }
    Object.assign(process.env, { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT })
    try {
      await telegramFunction({ method: 'GET', query: Object.fromEntries(u.searchParams) }, res, { fetchImpl: fullTelegram.fetchImpl, pageFetch: noPages })
    } finally {
      process.env = saved
    }
    return { ok: true, status: 200, json: async () => res.body }
  }
  const fresh = memoryApp()
  fresh.deps.config = proxyConfig
  await runCheck({ ...fresh.deps, token: '', fetchImpl: fullServer })
  assert.equal(hits, 1)
  assert.equal(fresh.jobs.length, 100)
})

test('filterUpdates keeps migration notices for the configured chat', () => {
  const out = filterUpdates([{ update_id: 1, message: { message_id: 1, chat: { id: -100777 }, migrate_from_chat_id: Number(CHAT) } }], CHAT)
  assert.equal(out[0].message.migrate_from_chat_id, Number(CHAT))
})

test('config: VITE_TELEGRAM_API is read', () => {
  assert.equal(readConfig({ VITE_TELEGRAM_API: '/api/telegram' }).apiUrl, '/api/telegram')
})


// ---------- Role and company from job page titles ----------

const { fromPageTitle, fromSlug } = await import('../src/telegram.js')
const { parseHead, readJobPage, isPrivateHost } = await import('../api/telegram.js')

test('page titles: common job-board formats give role and company', () => {
  const cases = [
    [{ title: 'Job Application for Senior Test Engineer - Payments at Northwind Systems, Inc.', ogTitle: 'Senior Test Engineer - Payments' }, 'Senior Test Engineer - Payments', 'Northwind Systems, Inc.'],
    [{ title: 'QA Analyst (Contract) @ Contoso', ogTitle: 'QA Analyst (Contract)' }, 'QA Analyst (Contract)', 'Contoso'],
    [{ title: 'Automation QA  @ Fabrikam Media' }, 'Automation QA', 'Fabrikam Media'],
    [{ title: 'Agentic QA Lead - Tailspin AI', ogTitle: 'Agentic QA Lead - Tailspin AI' }, 'Agentic QA Lead', 'Tailspin AI'],
    [{ title: 'Litware [ISO] Senior Test Engineer (AI skilled) | SmartRecruiters', ogTitle: '[ISO] Senior Test Engineer (AI skilled)', siteName: 'Litware' }, '[ISO] Senior Test Engineer (AI skilled)', 'Litware'],
    [{ title: 'Junior QA Engineer / Software Tester | Pune / Remote | Proseware Careers', ogTitle: 'Junior QA Engineer / Software Tester | Pune / Remote | Proseware Careers', siteName: 'Proseware Infotech' }, 'Junior QA Engineer / Software Tester', 'Proseware Infotech'],
    [{ title: 'Adatum hiring Senior SDET in Bengaluru, Karnataka, India | LinkedIn' }, 'Senior SDET', 'Adatum'],
  ]
  for (const [page, role, company] of cases) assert.deepEqual(fromPageTitle(page), { role, company }, page.title)
})

test('page titles: careers home pages give the company only; blocked pages give nothing', () => {
  assert.deepEqual(fromPageTitle({ title: 'Careers at Wingtip: AI, Design and Marketing Jobs', ogTitle: 'Careers at Wingtip', siteName: 'Wingtip' }), { role: undefined, company: 'Wingtip' })
  assert.deepEqual(fromPageTitle({ title: 'Careers In | Woodgrove Academy', ogTitle: 'Careers In | Woodgrove Academy', siteName: 'Woodgrove Academy' }), { role: undefined, company: 'Woodgrove Academy' })
  assert.deepEqual(fromPageTitle({ title: 'Just a moment...' }), { role: undefined, company: undefined })
  assert.deepEqual(fromPageTitle(undefined), {})
})

test('links: the company segment is not used as the role; ids before a slug are dropped', () => {
  assert.equal(fromSlug('https://jobs.ashbyhq.com/jump-app/86b3df3f-0658-4949-914d-b701e18e128f').role, undefined)
  assert.equal(fromSlug('https://jobs.deel.com/halo-media/job-details/4a223c8b-4849-4501-acfc-255cebc89fca/overview').role, undefined)
  assert.equal(fromSlug('https://jobs.smartrecruiters.com/Litware/744000165273059--iso-senior-test-engineer-ai-skilled-').role, 'Iso Senior Test Engineer AI Skilled')
  assert.equal(fromSlug(SAMPLE.split(' ').pop()).role, 'Remote QA Engineer In India')
})

test('server reads only the page head, from public http(s) pages', async () => {
  const html = `<html><head><title>Job Application for QA Lead at Contoso &amp; Co</title>
    <meta content="QA Lead" property="og:title"><meta property='og:site_name' content='Contoso'></head><body>${'x'.repeat(10)}</body></html>`
  assert.deepEqual(parseHead(html), { title: 'Job Application for QA Lead at Contoso & Co', ogTitle: 'QA Lead', siteName: 'Contoso' })
  const seen = []
  const pageFetch = async url => {
    seen.push(url)
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  assert.equal((await readJobPage('https://boards.example.com/jobs/1', pageFetch)).ogTitle, 'QA Lead')
  for (const bad of ['http://localhost:3000/x', 'http://127.0.0.1/x', 'http://10.1.2.3/x', 'http://192.168.0.5/x', 'http://[::1]/x', 'file:///etc/hosts']) {
    assert.equal(await readJobPage(bad, pageFetch), undefined, bad)
  }
  assert.equal(seen.length, 1, 'private and non-http links are never fetched')
  const pdf = async () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })
  assert.equal(await readJobPage('https://example.com/job.pdf', pdf), undefined)
  assert.ok(isPrivateHost('printer.local') && !isPrivateHost('jobs.lever.co'))
})

test('through the server, cards get role and company from the job page', async () => {
  const pages = {
    'https://boards.example.com/contoso/jobs/1': '<title>Job Application for Senior SDET at Contoso</title>',
    'https://jobs.ashbyhq.com/jump-app/86b3df3f-0658-4949-914d-b701e18e128f': '<title>QA Analyst (Global Contract) @ Jump</title>',
  }
  const pageFetch = async url => new Response(pages[url] ?? '<title>Not found</title>', { status: pages[url] ? 200 : 404, headers: { 'content-type': 'text/html' } })
  const telegram = mockFetch(serveUpdates([
    channelUpdate(1, post(1, { caption: 'Photo from chirag https://boards.example.com/contoso/jobs/1', photo: [{}] })),
    channelUpdate(2, post(2, { text: 'https://jobs.ashbyhq.com/jump-app/86b3df3f-0658-4949-914d-b701e18e128f?utm_source=x' })),
    channelUpdate(3, post(3, { text: 'https://gone.example.com/job/9' })),
  ]))
  const viaServer = async url => {
    const u = new URL(url, 'https://app.example')
    const res = fakeRes()
    const saved = { ...process.env }
    Object.assign(process.env, { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT })
    try {
      await telegramFunction({ method: 'GET', query: Object.fromEntries(u.searchParams) }, res, { fetchImpl: telegram.fetchImpl, pageFetch, retryDelay: 1 })
    } finally {
      process.env = saved
    }
    return { ok: res.statusCode === 200, status: res.statusCode, json: async () => res.body }
  }
  const app = memoryApp()
  app.deps.config = { ...config, apiUrl: '/api/telegram' }
  await runCheck({ ...app.deps, token: '', fetchImpl: viaServer })
  const byId = Object.fromEntries(app.jobs.map(j => [j.telegramMessageId, j]))
  assert.deepEqual([byId[1].role, byId[1].company, byId[1].needsDetails], ['Senior SDET', 'Contoso', false])
  assert.deepEqual([byId[2].role, byId[2].company, byId[2].needsDetails], ['QA Analyst (Global Contract)', 'Jump', false])
  assert.equal(byId[3].needsDetails, true, 'page could not be read: still Needs details')
})

test('existing "Needs details" cards are filled in later; typed text is kept', async () => {
  const msgA = post(21, { text: 'https://boards.example.com/a', jobPage: { title: 'Job Application for QA Engineer at Alpha' } })
  const msgB = post(22, { text: 'https://boards.example.com/b', jobPage: { title: 'Job Application for SDET at Beta' } })
  const cardA = { ...jobFromPost(post(21, { text: 'https://boards.example.com/a' }), config, TODAY), id: 'A' }
  const cardB = { ...jobFromPost(post(22, { text: 'https://boards.example.com/b' }), config, TODAY), id: 'B', company: 'Beta (typed by me)' }
  assert.equal(cardA.needsDetails, true)
  const { fetchImpl } = mockFetch(() => ({ body: { ok: true, result: [channelUpdate(30, msgA), channelUpdate(31, msgB)] } }))
  const app = memoryApp([cardA, cardB], { chatId: CHAT, offset: 32 }) // both posts already seen
  app.deps.config = { ...config, apiUrl: 'https://app.example/api/telegram' }
  const result = await runCheck({ ...app.deps, token: '', fetchImpl })
  assert.equal(result.updated, 2)
  assert.equal(result.added, 0)
  const a = app.jobs.find(j => j.id === 'A')
  const b = app.jobs.find(j => j.id === 'B')
  assert.deepEqual([a.company, a.role, a.needsDetails], ['Alpha', 'QA Engineer', false])
  assert.deepEqual([b.company, b.role, b.needsDetails], ['Beta (typed by me)', 'SDET', false])
  assert.equal(app.jobs.length, 2)
})


test('a saved offset from another chat (or with no chat) is not used: earlier skipped posts are added', async () => {
  const all = [channelUpdate(100, post(1, { text: 'https://jobs.lever.co/acme/1' })), channelUpdate(101, post(2, { text: 'https://jobs.lever.co/globex/2' }))]
  // Server mode: the server always returns every waiting post.
  const { fetchImpl } = mockFetch(() => ({ body: { ok: true, result: all } }))
  for (const state of [{ chatId: '-100111', offset: 102 }, { offset: 102 }]) {
    const app = memoryApp([], state)
    app.deps.config = { ...config, apiUrl: 'https://app.example/api/telegram' }
    const result = await runCheck({ ...app.deps, token: '', fetchImpl })
    assert.equal(result.added, 2, JSON.stringify(state))
    assert.equal(app.state.chatId, CHAT)
    assert.equal(app.state.offset, 102)
    // Next check: same chat now, nothing added twice.
    assert.equal((await runCheck({ ...app.deps, token: '', fetchImpl })).added, 0)
  }
})


test('server function: a cut-short read (two callers at once) is read again', async () => {
  const all = Array.from({ length: 13 }, (_, i) => channelUpdate(500 + i, post(i + 1, { text: `Company: C${i}\nRole: R${i}` })))
  let reads = 0
  const { fetchImpl, calls } = mockFetch(method => {
    if (method === 'getWebhookInfo') return { body: { ok: true, result: { url: '', pending_update_count: 13 } } }
    reads += 1
    return { body: { ok: true, result: reads === 1 ? all.slice(0, 1) : all } }
  })
  const res = await callFunction({ fetchImpl })
  assert.equal(res.body.result.length, 13)
  assert.deepEqual(calls.map(c => c.method), ['getUpdates', 'getWebhookInfo', 'getUpdates', 'getWebhookInfo'].slice(0, calls.length))
  assert.equal(reads, 2)

  // Everything came back: no second read.
  const full = mockFetch(method => (method === 'getWebhookInfo' ? { body: { ok: true, result: { pending_update_count: 13 } } } : { body: { ok: true, result: all } }))
  assert.equal((await callFunction({ fetchImpl: full.fetchImpl })).body.result.length, 13)
  assert.equal(full.calls.filter(c => c.method === 'getUpdates').length, 1)

  // Still short after 3 reads: return what there is.
  const stuck = mockFetch(method => (method === 'getWebhookInfo' ? { body: { ok: true, result: { pending_update_count: 13 } } } : { body: { ok: true, result: all.slice(0, 1) } }))
  assert.equal((await callFunction({ fetchImpl: stuck.fetchImpl })).body.result.length, 1)
  assert.equal(stuck.calls.filter(c => c.method === 'getUpdates').length, 3)
})
