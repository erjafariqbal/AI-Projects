// "Logged in" flag for this browser session (§20). Not a credential: nothing the user typed is kept.
// Values: '1' = logged in, 'google' = logged in and Google was connected this session
// (after a reload the token is gone, so the toolbar shows "Reconnect").
const KEY = 'jt_logged_in'

function read() {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

function write(value) {
  try {
    if (value) sessionStorage.setItem(KEY, value)
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage blocked: the login lasts until this page is reloaded.
  }
}

export const isLoggedIn = () => Boolean(read())

export const googleUsedThisSession = () => read() === 'google'

export const logIn = withGoogle => write(withGoogle ? 'google' : '1')

export const logOut = () => write(null)

// Keeps the flag in step with Google, only while logged in.
export function noteGoogle(connected) {
  if (read()) write(connected ? 'google' : '1')
}
