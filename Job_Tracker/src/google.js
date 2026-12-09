import { useSyncExternalStore } from 'react'
import { googleUsedThisSession, noteGoogle } from './session'

// Google sign-in with Google Identity Services (token client, popup flow).
// The access token is kept only in this module's memory, never in IndexedDB or localStorage.
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID
const GIS_SRC = 'https://accounts.google.com/gsi/client'
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email'
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created'
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo'

const CALENDAR_DENIED = 'Calendar access not allowed'
const POPUP_BLOCKED = 'The sign-in pop-up was blocked. Allow pop-ups for this site, then try again.'

let state = {
  // After a reload the token is gone: "Reconnect" if Google was connected earlier this session.
  status: googleUsedThisSession() ? 'expired' : 'disconnected', // disconnected | connecting | connected | expired
  loading: false, // Google's sign-in script is loading
  email: '',
  error: '',
  calendar: false, // the Calendar permission has been granted
  calendarPending: false,
}
let accessToken = null
let expiresAt = 0
let expiryTimer
let signInClient = null
let calendarClient = null
let finishCalendar = null // resolves the pending requestCalendarAccess()
const listeners = new Set()

function update(patch) {
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useGoogle = () => useSyncExternalStore(subscribe, () => state)

export const calendarReady = () => state.status === 'connected' && state.calendar

const LOAD_ERROR =
  'Google sign-in couldn’t load. Check your internet connection or content blocker, then try again.'

// Loads Google's script ahead of the click, so the sign-in pop-up isn't blocked.
export function prepareGoogle() {
  if (signInClient || state.loading) return
  if (!CLIENT_ID) {
    update({ error: 'Google sign-in isn’t set up: VITE_GOOGLE_CLIENT_ID is missing.' })
    return
  }
  update({ loading: true, error: '' })
  const script = document.createElement('script')
  const failed = () => {
    script.remove()
    update({ loading: false, error: LOAD_ERROR })
  }
  script.src = GIS_SRC
  script.async = true
  script.onerror = failed
  script.onload = () => {
    const oauth = window.google?.accounts?.oauth2
    if (!oauth) {
      failed()
      return
    }
    signInClient = oauth.initTokenClient({
      client_id: CLIENT_ID,
      scope: `${DRIVE_SCOPE} ${EMAIL_SCOPE}`,
      include_granted_scopes: true,
      callback: handleSignIn,
      error_callback: handleSignInPopupError,
    })
    // Incremental permission: Calendar is asked for only when the user turns it on.
    calendarClient = oauth.initTokenClient({
      client_id: CLIENT_ID,
      scope: CALENDAR_SCOPE,
      include_granted_scopes: true,
      prompt: '',
      callback: handleCalendar,
      error_callback: error =>
        settleCalendar(error.type === 'popup_failed_to_open' ? POPUP_BLOCKED : CALENDAR_DENIED),
    })
    update({ loading: false })
  }
  document.head.append(script)
}

export function connectGoogle() {
  if (!signInClient) {
    prepareGoogle() // retry after a failed load; the next click opens the pop-up
    return
  }
  update({ status: 'connecting', error: '' })
  signInClient.requestAccessToken()
}

// Asks for the Calendar permission (signing in too, if needed). Call it directly from a click.
// Resolves to { ok, error }.
export function requestCalendarAccess() {
  if (!calendarClient) {
    prepareGoogle()
    return Promise.resolve({
      ok: false,
      error: state.error || 'Google sign-in is still loading. Try again in a moment.',
    })
  }
  finishCalendar?.({ ok: false, error: '' })
  return new Promise(resolve => {
    finishCalendar = resolve
    update({ calendarPending: true })
    calendarClient.requestAccessToken(
      state.status === 'connected'
        ? { login_hint: state.email }
        : { scope: `${DRIVE_SCOPE} ${EMAIL_SCOPE} ${CALENDAR_SCOPE}` },
    )
  })
}

function settleCalendar(error) {
  update({ calendarPending: false })
  finishCalendar?.({ ok: !error, error })
  finishCalendar = null
}

export function disconnectGoogle() {
  if (accessToken) window.google?.accounts.oauth2.revoke(accessToken, () => {})
  clearToken()
  noteGoogle(false)
  update({ status: 'disconnected', email: '', error: '', calendar: false })
}

const granted = (response, ...scopes) =>
  window.google.accounts.oauth2.hasGrantedAllScopes(response, ...scopes)

const signInFailed = error => update({ status: 'disconnected', email: '', error, calendar: false })

// Reads the account's email, then keeps the token in memory until it expires.
async function useToken(response) {
  const reply = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${response.access_token}` },
  })
  if (!reply.ok) throw new Error(`userinfo ${reply.status}`)
  const { email } = await reply.json()
  if (!email) throw new Error('no email')
  accessToken = response.access_token
  const lifetime = Number(response.expires_in) * 1000
  expiresAt = Date.now() + lifetime
  clearTimeout(expiryTimer)
  expiryTimer = setTimeout(expire, lifetime)
  noteGoogle(true)
  update({ status: 'connected', email, error: '', calendar: granted(response, CALENDAR_SCOPE) })
}

const READ_FAILED =
  'Signed in, but your Google account couldn’t be read. Check your connection and try again.'

async function handleSignIn(response) {
  if (response.error) {
    signInFailed(
      response.error === 'access_denied'
        ? 'Access was denied, so Google Drive isn’t connected.'
        : `Google sign-in failed: ${response.error_description || response.error}`,
    )
    return
  }
  if (!granted(response, DRIVE_SCOPE, EMAIL_SCOPE)) {
    signInFailed('Google Drive permission wasn’t granted. Connect again and allow every item Google lists.')
    return
  }
  try {
    await useToken(response)
  } catch {
    signInFailed(READ_FAILED)
  }
}

async function handleCalendar(response) {
  if (response.error || !granted(response, CALENDAR_SCOPE, DRIVE_SCOPE, EMAIL_SCOPE)) {
    settleCalendar(CALENDAR_DENIED) // any existing sign-in stays as it was
    return
  }
  try {
    await useToken(response)
    settleCalendar('')
  } catch {
    settleCalendar(READ_FAILED)
  }
}

function handleSignInPopupError(error) {
  if (error.type === 'popup_failed_to_open') {
    signInFailed(POPUP_BLOCKED)
  } else if (error.type === 'popup_closed') {
    signInFailed(
      `The sign-in window closed before finishing. If Google showed “origin_mismatch”, add ${window.location.origin} to the client’s Authorized JavaScript origins.`,
    )
  } else {
    signInFailed('Google sign-in failed. Please try again.')
  }
}

function clearToken() {
  accessToken = null
  expiresAt = 0
  clearTimeout(expiryTimer)
}

function expire() {
  clearToken()
  update({ status: 'expired', error: '', calendar: false })
}

export class GoogleError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status // 401 = sign in again, 0 = network
  }
}

const SIGN_IN_AGAIN = 'Your Google sign-in expired. Reconnect and try again.'

// fetch() for Google's REST APIs with the in-memory access token.
export async function googleFetch(url, { headers, ...options } = {}) {
  if (accessToken && Date.now() >= expiresAt) expire()
  if (!accessToken) throw new GoogleError(SIGN_IN_AGAIN, 401)
  let reply
  try {
    reply = await fetch(url, {
      ...options,
      headers: { ...headers, Authorization: `Bearer ${accessToken}` },
    })
  } catch {
    throw new GoogleError('Couldn’t reach Google. Check your internet connection.', 0)
  }
  if (reply.status === 401) {
    expire()
    throw new GoogleError(SIGN_IN_AGAIN, 401)
  }
  if (!reply.ok) {
    const body = await reply.json().catch(() => null)
    throw new GoogleError(body?.error?.message || `Google returned error ${reply.status}.`, reply.status)
  }
  return reply.status === 204 ? null : reply.json()
}

// Timers pause while a computer sleeps, so check again when the tab comes back.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (state.status === 'connected' && Date.now() >= expiresAt) expire()
  })
}
