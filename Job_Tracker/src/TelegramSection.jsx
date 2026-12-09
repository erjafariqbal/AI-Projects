import { useState } from 'react'
import { Clock, KeyRound, Radar, RefreshCw, Send, Timer } from 'lucide-react'
import { Segmented } from './ui'

const AUTO_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 5, label: '5 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
]

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

// Telegram leads, in the settings panel. The bot token is never shown.
export default function TelegramSection({ telegram, jobs }) {
  const [pasted, setPasted] = useState('')
  const [confirmWebhook, setConfirmWebhook] = useState(false)
  const { configured, state, error, checking, detect } = telegram
  const needDetails = jobs.filter(j => j.needsDetails).length
  const added = state.added ?? 0

  let title = 'Telegram not configured'
  let caption = 'Add VITE_TELEGRAM_BOT_TOKEN and VITE_TELEGRAM_CHAT_ID to .env.local, then restart the app.'
  if (configured) {
    title = checking ? 'Checking Telegram…' : telegram.paused ? 'Telegram paused' : 'Watching your Telegram channel'
    caption = `Job posts in chat ${telegram.chatId} are added to Wishlist automatically.`
  } else if (telegram.hasToken) {
    caption = 'Add VITE_TELEGRAM_CHAT_ID to .env.local. Detect chat shows the id.'
  }

  return (
    <section className="ios-section telegram-section">
      <div className="section-row">
        <h3 className="ios-section-title">Telegram</h3>
        <div className="section-actions">
          <button
            type="button"
            className="glass-btn small"
            onClick={telegram.detectChat}
            disabled={!telegram.hasToken || detect?.loading}
          >
            <Radar size={13} aria-hidden="true" /> {detect?.loading ? 'Detecting…' : 'Detect chat'}
          </button>
          <button
            type="button"
            className="glass-btn small"
            onClick={telegram.check}
            disabled={!configured || checking}
          >
            <RefreshCw size={13} aria-hidden="true" /> {checking ? 'Checking…' : 'Check now'}
          </button>
        </div>
      </div>
      <div className="ios-group">
        <div className="ios-row account-row">
          <span className="status-icon" aria-hidden="true">
            <Send size={18} />
          </span>
          <div className="grow">
            <strong>{title}</strong>
            <small className="muted">{caption}</small>
          </div>
        </div>
        {error && (
          <div className="row-error telegram-error" role="alert">
            <span>{error.message}</span>
            {error.webhook &&
              (confirmWebhook ? (
                <span className="telegram-confirm">
                  Delete the bot’s webhook? Anything else that uses it will stop getting posts.
                  <button type="button" className="glass-btn small" onClick={() => setConfirmWebhook(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="glass-btn small danger-text"
                    onClick={() => {
                      setConfirmWebhook(false)
                      telegram.removeWebhook()
                    }}
                  >
                    Delete webhook
                  </button>
                </span>
              ) : (
                <button type="button" className="glass-btn small" onClick={() => setConfirmWebhook(true)}>
                  Delete webhook…
                </button>
              ))}
          </div>
        )}
        {telegram.notice && <p className="row-note">{telegram.notice}</p>}
        <div className="ios-row">
          <KeyRound size={16} className="muted" aria-hidden="true" />
          <span className="grow">Bot token</span>
          {telegram.proxy ? (
            <span className="muted">Kept on the server</span>
          ) : telegram.envToken ? (
            <span className="muted">Using token from environment</span>
          ) : telegram.hasToken ? (
            <span className="muted">Pasted token · this session only</span>
          ) : (
            <form
              className="telegram-token"
              onSubmit={e => {
                e.preventDefault()
                telegram.applySessionToken(pasted)
                setPasted('')
              }}
            >
              <input
                type="password"
                autoComplete="off"
                aria-label="Bot token for this session"
                placeholder="Paste for this session"
                value={pasted}
                onChange={e => setPasted(e.target.value)}
              />
              <button type="submit" className="glass-btn small" disabled={!pasted.trim()}>
                Use
              </button>
            </form>
          )}
        </div>
        <div className="ios-row">
          <Timer size={16} className="muted" aria-hidden="true" />
          <span className="grow">Auto-check</span>
          <Segmented
            ariaLabel="Auto-check Telegram"
            className="telegram-auto"
            options={AUTO_OPTIONS}
            value={telegram.minutes}
            onChange={telegram.setMinutes}
          />
        </div>
        <div className="ios-row">
          <Clock size={16} className="muted" aria-hidden="true" />
          <span className="grow">
            Last checked: {state.lastChecked ? timeFormat.format(new Date(state.lastChecked)) : 'never'}
          </span>
          <span className="muted">
            {added} added automatically · {needDetails} need details
          </span>
        </div>
      </div>
      {detect && !detect.loading && (
        <div className="ios-group telegram-detect">
          {detect.error ? (
            <p className="row-error" role="alert">
              {detect.error}
            </p>
          ) : detect.chats.length === 0 ? (
            <div className="ios-row muted">No recent posts found. Post in the channel, then try again.</div>
          ) : (
            detect.chats.map(chat => (
              <div key={chat.id} className="ios-row">
                <span className="grow">
                  <strong>{chat.title || 'Untitled chat'}</strong>
                  <small className="muted">{chat.type}</small>
                </span>
                <code>{chat.id}</code>
              </div>
            ))
          )}
        </div>
      )}
      <p className="ios-note">
        New job posts are added to Wishlist without a Save step. Telegram keeps posts for about 24 hours,
        so open the app at least once a day.
      </p>
    </section>
  )
}
