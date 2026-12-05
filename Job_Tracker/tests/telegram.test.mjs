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
      app.jobs.push(...list)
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
  const app = memoryApp([], { offset: 50, added: 3 })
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
  const app = memoryApp([], { offset: 5 })
  app.deps.addJobs = async () => {
    app.events.push('addJobs')
    throw new Error('IndexedDB write failed')
  }
  await assert.rejects(runCheck({ ...app.deps, fetchImpl }), /IndexedDB write failed/)
  assert.equal(app.state.offset, 5, 'offset not moved when the write failed')
  assert.deepEqual(app.events, ['addJobs'])

  // Next check: the same updates come back and are added once.
  const ok = memoryApp([], { offset: 5 })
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
