import { useEffect, useRef, useState } from 'react'
import { Check, Lock, User } from 'lucide-react'
import { ensureFolder } from './drive'
import { connectGoogle, disconnectGoogle, prepareGoogle, useGoogle } from './google'
import './login.css'

// Login page (§20).
// Part 1, Username / Password: a dummy login. Nothing typed is read, validated, stored or sent;
// the inputs have no `name`, and the form never submits to a URL.
// Part 2, Login with Google: the same sign-in as "Connect Google Drive", then the
// Job_Tracker_Resumes folder is found or created. Only success opens the Dashboard.
export default function LoginPage({ onLogin }) {
  const google = useGoogle()
  const wanted = useRef(false) // a Google login was started from this page
  const [preparing, setPreparing] = useState(false)
  const [folderError, setFolderError] = useState('')

  useEffect(() => {
    prepareGoogle() // loads Google's script now, so the pop-up isn't blocked on the click
  }, [])

  useEffect(() => {
    if (!wanted.current) return
    if (google.status === 'connected') {
      wanted.current = false
      setPreparing(true)
      ensureFolder(null)
        .then(() => onLogin(true))
        .catch(error => {
          // Never "Connected" after a failed login: sign out of Google again and stay here.
          disconnectGoogle()
          setPreparing(false)
          setFolderError(`Signed in, but Google Drive couldn’t be prepared: ${error.message}`)
        })
    } else if (google.status !== 'connecting' && google.error) {
      wanted.current = false // the sign-in failed; google.error explains why
    }
  }, [google.status, google.error, onLogin])

  function startGoogle() {
    setFolderError('')
    wanted.current = true
    connectGoogle()
  }

  function submit(event) {
    event.preventDefault()
    onLogin(false)
  }

  const busy = preparing || google.status === 'connecting'
  const error = folderError || (google.status !== 'connected' && !busy ? google.error : '')
  const googleLabel = google.loading ? 'Loading Google…' : busy ? 'Connecting…' : 'Login with Google'

  return (
    <main className="login-page">
      <div className="login-card">
        <div className="login-head">
          <span className="login-logo" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
            </svg>
          </span>
          <h1>Job Tracker</h1>
          <p>Login here</p>
        </div>

        <form className="login-form" onSubmit={submit} autoComplete="off">
          <label htmlFor="login-username">Username</label>
          <div className="login-field">
            <User size={18} aria-hidden="true" />
            <input id="login-username" type="text" placeholder="Enter your username" autoComplete="off" />
          </div>
          <label htmlFor="login-password">Password</label>
          <div className="login-field">
            <Lock size={18} aria-hidden="true" />
            <input id="login-password" type="password" placeholder="Enter your password" autoComplete="off" />
          </div>
          <button type="submit" className="login-submit">
            Submit
          </button>
        </form>

        <div className="login-or">
          <span aria-hidden="true" />
          or
          <span aria-hidden="true" />
        </div>

        {preparing ? (
          <div className="login-connected" role="status">
            <Check size={18} strokeWidth={2.4} aria-hidden="true" />
            Connected as {google.email}. Preparing your Google Drive folder…
          </div>
        ) : (
          <button
            type="button"
            className="login-google"
            onClick={startGoogle}
            disabled={google.loading || busy}
          >
            <GoogleLogo />
            {googleLabel}
          </button>
        )}
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}

        <p className="login-note">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
          </svg>
          <span>Your jobs stay on this device. Resumes go to your own Google Drive.</span>
        </p>
      </div>
    </main>
  )
}

function GoogleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.4673-.806 5.9564-2.1805l-2.9087-2.2581c-.8059.54-1.8368.859-3.0477.859-2.3441 0-4.3282-1.5831-5.036-3.7104H.9574v2.3318C2.4382 15.9832 5.4818 18 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.71c-.18-.54-.2822-1.1168-.2822-1.71s.1023-1.17.2823-1.71V4.9582H.9573A8.9965 8.9965 0 0 0 0 9c0 1.4523.3477 2.8268.9573 4.0418L3.964 10.71z" />
      <path fill="#EA4335" d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.964 7.29C4.6718 5.1627 6.6559 3.5795 9 3.5795z" />
    </svg>
  )
}
