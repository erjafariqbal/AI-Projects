import { useCallback, useEffect, useRef, useState } from 'react'
import * as db from './db'
import { todayStr } from './jobUtils'
import {
  AUTO_CHECK_OPTIONS,
  SKIPPED,
  deleteWebhook,
  detectChats,
  exclusive,
  readConfig,
  redact,
  runCheck,
} from './telegram'

// Read once. Without a token and a chat id the feature stays completely off.
const ENV = readConfig({
  VITE_TELEGRAM_BOT_TOKEN: import.meta.env.VITE_TELEGRAM_BOT_TOKEN,
  VITE_TELEGRAM_CHAT_ID: import.meta.env.VITE_TELEGRAM_CHAT_ID,
  VITE_TELEGRAM_LINK_BASE: import.meta.env.VITE_TELEGRAM_LINK_BASE,
  VITE_TELEGRAM_AUTO_CHECK_MINUTES: import.meta.env.VITE_TELEGRAM_AUTO_CHECK_MINUTES,
  VITE_TELEGRAM_API: import.meta.env.VITE_TELEGRAM_API,
})

const TAB_ID = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random())
const browserFetch = (...args) => window.fetch(...args)

// Settings keys. None of them is part of JSON Export / Import.
// telegram: { offset, lastChecked, added, migratedFrom, migratedChatId }
const STATE_KEY = 'telegram'
const AUTO_KEY = 'telegramAutoCheck'
const LEASE_KEY = 'telegramLease'

const runExclusive = task =>
  exclusive(task, {
    locks: typeof navigator !== 'undefined' ? navigator.locks : undefined,
    updateLease: change => db.updateSetting(LEASE_KEY, change),
    owner: TAB_ID,
  })

// Checks the Telegram channel on load, when the tab is shown again and every N minutes.
export function useTelegram({ loaded, settings, addJobs, updateSetting, setSetting }) {
  const [sessionToken, setSessionToken] = useState('') // pasted token, memory only
  const token = ENV.token || sessionToken
  // A token in the page means direct calls (local); otherwise the server function, if set.
  const proxy = !token && Boolean(ENV.apiUrl)
  const config = proxy ? ENV : { ...ENV, apiUrl: '' }
  const configured = Boolean(ENV.chatId && (token || proxy))
  const saved = settings[AUTO_KEY]
  const minutes = AUTO_CHECK_OPTIONS.includes(saved) ? saved : ENV.defaultMinutes

  const [view, setView] = useState({ checking: false, error: null, paused: false, notice: '' })
  const [detect, setDetect] = useState(null) // { loading, chats, error }
  const running = useRef(false)
  const paused = useRef(false)
  const waitUntil = useRef(0) // 429: no check before this time
  const retryTimer = useRef(null)
  const latest = useRef(null)
  latest.current = { token, configured, config, proxy, addJobs, updateSetting }

  const check = useCallback(async ({ manual = false } = {}) => {
    const { token: tk, configured: ready, config, proxy: viaServer, addJobs: add, updateSetting: update } = latest.current
    if (!ready || running.current) return
    if (!manual && (paused.current || Date.now() < waitUntil.current)) return
    running.current = true
    setView(v => ({ ...v, checking: true, notice: '' }))
    try {
      const result = await runExclusive(() =>
        runCheck({
          config,
          token: tk,
          fetchImpl: browserFetch,
          readState: () => db.getSetting(STATE_KEY), // fresh, in case another tab checked
          getJobs: db.getAllJobs,
          addJobs: add,
          saveState: change => update(STATE_KEY, change),
          today: todayStr(),
          now: () => new Date().toISOString(),
        }),
      )
      paused.current = false
      waitUntil.current = 0
      setView({
        checking: false,
        error: null,
        paused: false,
        notice:
          result === SKIPPED
            ? manual
              ? 'Another Job Tracker tab is checking Telegram right now.'
              : ''
            : result.migratedTo
              ? `The group became a supergroup. Its new chat id is ${result.migratedTo}; update VITE_TELEGRAM_CHAT_ID.`
              : '',
      })
    } catch (error) {
      const message = redact(error?.message || 'Telegram check failed.', tk)
      const kind = error?.kind ?? 'api'
      // Through the server, a 409 without a webhook only means two readers met; try again later.
      const stop = kind === 'unauthorized' || (kind === 'conflict' && (error.webhook || !viaServer))
      if (stop) paused.current = true
      if (kind === 'rate-limit') {
        waitUntil.current = Date.now() + error.retryAfter * 1000
        clearTimeout(retryTimer.current)
        retryTimer.current = setTimeout(() => check(), error.retryAfter * 1000)
      }
      setView({
        checking: false,
        paused: stop,
        notice: '',
        error: { kind, message, webhook: Boolean(error?.webhook) && !viaServer },
      })
    } finally {
      running.current = false
    }
  }, [])

  // On load and whenever the tab becomes visible again.
  useEffect(() => {
    if (!configured || !loaded) return undefined
    check()
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [configured, loaded, check])

  // Every N minutes while the app is open. Paused after a 401 or 409.
  useEffect(() => {
    if (!configured || !loaded || !minutes || view.paused) return undefined
    const timer = setInterval(() => check(), minutes * 60000)
    return () => clearInterval(timer)
  }, [configured, loaded, minutes, view.paused, check])

  useEffect(() => () => clearTimeout(retryTimer.current), [])

  const detectChat = useCallback(async () => {
    const tk = latest.current.token
    if (!tk) return
    setDetect({ loading: true, chats: [], error: '' })
    try {
      const chats = await runExclusive(() => detectChats({ token: tk, fetchImpl: browserFetch }))
      setDetect(
        chats === SKIPPED
          ? { loading: false, chats: [], error: 'Another Job Tracker tab is checking Telegram. Try again in a moment.' }
          : { loading: false, chats, error: '' },
      )
    } catch (error) {
      setDetect({ loading: false, chats: [], error: redact(error?.message, tk) })
    }
  }, [])

  // Only after the user has confirmed it in Settings.
  const removeWebhook = useCallback(async () => {
    const tk = latest.current.token
    try {
      await deleteWebhook({ token: tk, fetchImpl: browserFetch })
      paused.current = false
      setView(v => ({ ...v, error: null, paused: false }))
      check({ manual: true })
    } catch (error) {
      setView(v => ({ ...v, error: { kind: error?.kind ?? 'api', message: redact(error?.message, tk) } }))
    }
  }, [check])

  return {
    configured,
    envToken: Boolean(ENV.token),
    proxy,
    hasToken: Boolean(token),
    chatId: ENV.chatId,
    minutes,
    state: settings[STATE_KEY] ?? {},
    ...view,
    detect,
    check: () => check({ manual: true }),
    detectChat,
    removeWebhook,
    setMinutes: value => setSetting(AUTO_KEY, value),
    applySessionToken: value => setSessionToken(value.trim()),
  }
}
