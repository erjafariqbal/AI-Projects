# Job Tracker — Requirements & Rules

The single reference for building, changing and deploying the Job Tracker. It combines the original specification with every later requirement and rule. Where a later instruction changed an earlier one, the later one is written here and the change is noted.

- **Project folder:** `/Users/zafariqbal/Documents/AIProject/Job_Tracker`
- **Local:** `http://localhost:6266`
- **Production:** `https://jafar-job-tracker.vercel.app`
- **Design screens:** `docs/design/` (see §14)

---

## 1. Working rules

### Scope
- Work only inside the project folder. Don't touch any other folder or project.
- Change only what the requirement needs. No refactoring, restyling, renaming or formatting-only edits unless the task asks for them.
- **Before editing**, list the files you will change. **At the end**, report exactly what changed: each file with a one-line reason.

### Data safety
- Existing jobs must still load after every update. Add new fields; never delete data.
- Keep everything that already works: jobs, drag and drop, edit, delete, Export/Import, Add date / interview date.

### Code
- Use only real, documented browser APIs. If unsure, ask instead of guessing.
- Never use the Google Client Secret anywhere in the app.

### Git and configuration
- Don't push to GitHub: no `git push`, no pull requests.
- Don't commit or switch Git branches unless the user asks.
- Don't change `.env.local`, the port (6266), `vite.config.js`, or Vercel project settings, domain or environment variables. Don't create a new Vercel project.

### Design
- The screens in `docs/design/` are the source of truth for layout, Liquid Glass style, colours, spacing and wording. This file is the source of truth for behaviour.
- After UI work, take screenshots of the app for each design screen, compare them side by side, and list any remaining differences honestly.

### Checks and deploy
- If any check fails, stop and report. Don't deploy.
- Don't deploy until the user says **"deploy"**. Then follow §16.

---

## 2. Overview

A **local-first Job Tracker**: a single-page **React** app built with **Vite**. All job data persists in the browser in **IndexedDB** (via the `idb` library). There is no backend server, except one small Vercel server function for Telegram (`api/telegram.js`, §19), added 5 Dec 2026 with the user's approval.

External services:
- **Google**, signed in with the user's own account:
  - **Google Drive** stores resume files and an optional backup of the job data.
  - **Google Calendar** (optional) holds interview events with email reminders.
- **Telegram Bot API** (optional, added 5 Dec 2026): reads job posts from the user's private Telegram channel and adds them to Wishlist (§19). Off unless configured.

Two views, using `react-router-dom`: **Board** (`/`) and **Report** (`/report`), behind a **Login** page (`/login`, §20, added 6 Dec 2026).

---

## 3. Data model

### Job

| Field | Type | Notes |
|---|---|---|
| Company name | Text | **Required** |
| Job title / role | Text | **Required** |
| LinkedIn job URL | URL | Clickable |
| Resume used | Dropdown (`resumeId`) | Picks from uploaded resumes; the dropdown shows the resume name, e.g. `SDE_Resume_v3`. Cards show only "Resume added" |
| Date applied | Date | Auto-set on creation, editable. The form label is **"Date applied"** |
| Salary range | Text | Optional, e.g. `₹25-30 LPA` or `$150-180K` |
| Notes | Textarea | Optional: recruiter name, referral info, etc. |
| Status | Enum | Maps to the Kanban column |
| Interview stage | Enum | Only for **Interview**: Scheduled, HR Round, First Round, Technical 1, Technical 2, On Hold, Final Round. Defaults to Scheduled when a job enters Interview |
| Status history | Array of `{ status, stage?, at }` | New entry on creation, on every column move and on every Interview stage change. Reports use these dates. For a job added with a past Date applied, the first entry uses that date, not today |
| Follow-up link | URL | Optional. A Gmail, Naukri or LinkedIn conversation link |
| Follow-up since | Date (`followUpSince`) | Auto-filled with today when a follow-up link is first added. **Editable**; may be a past date, never a future date. The Pending day count starts from this date |
| Follow-up log | Array of `{ status, comment, at }` | Comments from the Follow-up pop-up, newest first |
| Interviews | Array of `{ stage, startTime, timeZone, durationMins, addToCalendar, synced, calendarEventId, calendarId, htmlLink, syncedAs, syncError }` | **Optional.** One entry per interview round. `startTime` is ISO 8601; `timeZone` is an IANA name such as `Asia/Kolkata` or `Asia/Dubai` |
| `telegramMessageId` | Number | **Optional.** Only on cards added from Telegram (§19). Used to skip duplicates |
| `telegramSource` | Text | **Optional.** Forwarded-from name, else the channel title |
| `needsDetails` | Boolean | **Optional.** `true` while Company or Role still reads "Needs details"; shows the badge on the card |

### Resume

| Field | Type | Notes |
|---|---|---|
| Name | Text | Taken from the file name (without extension), editable |
| File name / type / size | Text / Text / Number | PDF, DOC or DOCX, up to 5 MB |
| `driveFileId` | Text | Google Drive file ID |
| `webViewLink` | URL | Opens the file in Google Drive |
| Uploaded at | Date | |
| File type | Text | MIME type (`fileType`) |

### IndexedDB stores
- `jobs`
- `resumes`
- `settings`: theme, Drive folder ID, last backup time, `useGoogleCalendar` (on/off), "Job Interviews" calendar ID, last "Add to Google Calendar" choice (`lastAddToCalendar`), Interview column "show all stages" choice (`showAllStages`, off by default), `driveFolderId`, `calendarId`, `pendingEventDeletes` (calendar events still to be removed). `useGoogleCalendar` is no longer used
  - Telegram (§19): `telegram` = `{ offset, lastChecked, added, migratedFrom, migratedChatId }`, `telegramAutoCheck` (minutes, 0 = Off), `telegramLease` (one-tab lease when the Web Locks API is missing)
- The database stays at **version 2**: no new stores or indexes. New data goes in optional job fields and settings values only.

JSON Export / Import and Drive backups include interviews and resumes. Older data without these fields must still load.
- Export carries the Telegram job fields. Telegram settings and the bot token are **never** exported, imported or backed up, and an import never changes the Telegram offset.

---

## 4. Kanban columns

Cards can be dragged and dropped between these columns:

1. **Wishlist**: saved jobs not applied to yet
2. **Applied**: application submitted
3. **Follow-up**: followed up with a recruiter or referral
4. **Interview**: in interview rounds, split into sub-stages
5. **Offer**: received an offer
6. **Rejected**: got a rejection

### Interview sub-stages
- Inside the Interview column, cards are grouped under sub-section headings in this order: **Scheduled, HR Round, First Round, Technical 1, Technical 2, On Hold, Final Round**. Each heading shows its own count.
- A sub-stage heading is shown **only when that stage has at least one job**. *(Changed 3 Dec 2026 from slim headings for empty stages.)*
- When the Interview column has no jobs, it shows "Drop jobs here" like the other columns, with no stage headings.
- A small **"Stages ▾"** toggle in the Interview column header shows all 7 stages with counts, including empty ones; clicking again hides the empty ones. The choice is remembered.
- A job moved into Interview starts in **Scheduled** (interview call received, no round started yet).
- Change the sub-stage from the **stage pill menu** on the card, the **Interview stage** dropdown in the Add/Edit form, or by dragging the card into another sub-section. To drag into an empty stage, turn **Stages ▾** on first.
- **On Hold** shows a pause icon in grey.
- When a job leaves Interview, its last stage is kept in history and the pill is hidden.
- Each sub-stage except On Hold can have an optional interview date and Google Calendar event (§9).

---

## 5. Core features

- Drag and drop cards between columns (`@dnd-kit/core`). Every move adds a status history entry.
- Add a new job via a modal / sheet form.
- Edit any card via the form.
- Delete a card with an iOS-style confirmation.
- A card shows company, role, a "Resume added" pill, salary (if entered), days since applied, and a clickable LinkedIn icon.
- Column headers show the count of cards in each column.
- Search / filter bar to find jobs by company name or role.
- Sort cards within a column by date: **Newest / Oldest**.
- Light / dark mode toggle.
- Export all data as JSON for backup; import JSON to restore.
- All create, edit and delete actions persist instantly to IndexedDB.
- Two views: **Board** (`/`) and **Report** (`/report`).

---

## 6. Summary strip (on the Board)

- A glass panel titled **Summary**, between the page title and the board.
- Period filter as an iOS segmented control: **Today | This Week | This Month**. Weeks start on **Monday**. Show the date range next to the title, e.g. "Mon 30 Nov – Sun 6 Dec 2026".
- 6 tiles: **Applied, Follow-ups, Interviews, Offers, Rejected, Response rate**. Interviews counts every sub-stage.
- Counts are the number of jobs that moved into that stage during the selected period, using status history dates.
- Response rate: of the jobs applied in the period, the % that ever reached Interview or Offer. Never above 100%.
- A **View Report** button opens the Report page.

---

## 7. Report page (`/report`)

Opened from **Report** in the toolbar or **View Report** in the Summary strip. Has **Back to Board** and **Export PDF** buttons.

### Filters
Change the filters, then press **Apply Filters**. **Reset** restores the defaults.

| Filter | Options |
|---|---|
| Date Range | Today, Yesterday, This Week, Last Week, Last 7 Days, This Month, Last Month, Last 30 Days (default), Custom Range (From / To) |
| Company | Text search |
| Role / Keyword | Text search, e.g. SDET, Playwright, QA Lead |
| Status | Multi-select chips for the 6 stages (all on by default) |
| Resume Used | Multi-select chips for each resume (all on by default) |
| Salary Mentioned | All jobs / Only with salary |

- Weeks start on Monday. Show the exact dates of the chosen range under the Date Range field.
- A job matches the date range if its date applied or any status change falls inside the range.
- The subtitle shows the range and match count, e.g. "Last 30 Days · 4 Nov – 3 Dec 2026 · 12 jobs match your filters".

### Content
1. **Summary table:** Stage, Count, % of Total, with a Total row.
2. **Jobs by Stage:** horizontal bar chart, one bar per stage in its status colour, with the count at the end of each bar.
3. **Interview by Stage:** Stage, Count (Scheduled, HR Round, First Round, Technical 1, Technical 2, On Hold, Final Round).
4. **Resume Performance:** per resume, Applied, Interviews, Offers and Interview Rate (jobs that reached Interview or Offer ÷ jobs applied with that resume).
5. **Job Details:** Company, Role, Resume, Date Applied, Status (with the sub-stage for Interview, e.g. "Interview · Technical 2"), Days Since, Salary. Click any column header to sort.

### Export
- **PDF only**, using `jspdf` + `jspdf-autotable`: a clean, light-themed PDF with the title, the filters used, the summary table, Interview by Stage, Resume Performance and Job Details.
- File name: `Job_Tracker_Report_<from>_<to>.pdf`.

---

## 8. Follow-up tracker

- **Follow-up link** field in the Add/Edit form: paste a Gmail, Naukri or LinkedIn conversation URL.
- The app detects the source from the URL (`mail.google.com` → Gmail, `naukri.com` → Naukri, `linkedin.com` → LinkedIn, anything else → Link) and shows a small chip with that name and icon. Clicking the chip opens the conversation in a new tab.
- **Follow-up since** date field next to the link: auto-filled with today when a link is added, editable, accepts past dates but not future dates. For a job added with a past Date applied, the default is still today, so the user picks the real date.
- **The day count starts from Follow-up since.** Changing the date updates the badge immediately. Adding a comment does **not** restart the count. Removing the link removes the badge.
- Day counts update on their own: recalculate when the tab becomes visible again and at midnight, without a page refresh.
- Cards with a follow-up link show a **Pending** badge: Today → 1 day → 2 days … 6 days → 1 week+ (7–13 days) → 2 weeks+ (14–29 days) → 1 month+ (30+ days).
- Badge colour by age: grey (0–2 days), amber (3–6 days), orange (7–13 days), red (14+ days). The text always states the age, so colour is never the only signal.
- Under the badge, the card shows the source chip and the latest comment (status in bold + comment text, one line, truncated).
- **Clicking the Pending badge opens the Follow-up pop-up** (comments only, like Asana):
  - Header: "Follow-up · <Company>", role underneath, close button.
  - "Open <Gmail/Naukri/LinkedIn> conversation" chip and a "Pending since <date> · <age>" chip, where the date is Follow-up since.
  - **Current status** chips: Email sent, Follow-up sent, In discussion, Waiting for reply, Call scheduled, Other.
  - **Add a comment** text box and an **Add comment** button.
  - **Activity** timeline, newest first: status, date and comment. The first (oldest) entry is "Link added · Day count started", dated Follow-up since.
- **No email is sent from the app.** The link only opens the real conversation.
- **Moving a job to Rejected removes the Pending badge** and stops the count. The card shows "Follow-up closed automatically". The comments stay in the job's history.

---

## 9. Interview dates & Google Calendar

Everything in this section is **optional**. A job can sit in any Interview sub-stage with no date, and the app never asks for Calendar permission unless the user turns the feature on.

### "Add date" on the card
- Every Interview card (all stages **except On Hold**) shows an **"Add date"** button under the stage pill.
- Works for a card created directly in Interview **and** a card moved into Interview.
- Clicking it, or clicking a saved date box, opens the **Interview pop-up**.

### Interview fields
- **Date:** `<input type="date">`. Clicking it opens a calendar (`showPicker()`). Past days are disabled (`min` = today).
- **Time:** `<input type="time" step="900">`. Clicking it opens a time picker (`showPicker()`), pre-filled with the next half hour from the computer's clock.
- Date and Time each show a visible **calendar / clock icon**; clicking the field or the icon opens the picker.
- **Time zone:** pre-filled from the computer (`Intl.DateTimeFormat().resolvedOptions().timeZone`), changeable. The picker lists IANA zones (`Intl.supportedValuesOf('timeZone')`) with a short name, e.g. "Asia/Kolkata (IST)".
- **Duration:** default **30 minutes**, changeable. *(Changed from the original 1 hour.)*
- A past date/time shows **"Pick a future date and time"** and disables Save. Past rounds stay as history.
- When the interview's time zone differs from the computer's, show the local time too, e.g. "That is 4:30 PM IST in your time zone".
- The same Date, Time and Time zone fields appear in the **Add/Edit form** when Status is Interview (not for On Hold).

### On the card
- A card with a date shows a small box under the stage pill:
  - Line 1: day, e.g. "Fri 5 Dec", with a green ✓ when it is in Google Calendar.
  - Line 2: time and zone, e.g. "3:00 PM GST".
  - Line 3 (only if the zone differs): local time, e.g. "= 4:30 PM IST".
  - Line 4: countdown, e.g. "in 2 days", plus "Not in calendar" when the switch was off.
  - The information matches the single-line example "Fri 5 Dec · 3:00 PM IST · in 2 days".
- Cards without a date show a small dashed **"Add date"** button (not on On Hold).
- After the time has passed, the box turns grey: "Interview was Fri 5 Dec".

### Interview pop-up
- Header: "Interview · <Company>", role and current round, close button.
- Date, Time, Duration and Time zone fields, plus the local-time note when zones differ.
- **Add to Google Calendar** switch, labelled "optional", caption "“Job Interviews” calendar · email reminder 30 minutes before". **Off by default**; remembers the user's last choice.
- The switch is **disabled only when not signed in to Google**, with the hint "Connect Google to use" and a Connect button. The first time it is turned on, the app asks for the Calendar permission; if the user declines, the switch turns off again and shows "Calendar access not allowed". With no stored choice it starts off. *(Changed 4 Dec 2026.)*
- When synced: "✓ In Google Calendar · Open event" (opens the event's `htmlLink`).
- **Earlier rounds** list for this job (stage, date and time).
- Buttons: **Remove date** (red, only when a date exists), **Download .ics**, **Save**.

### Google Calendar behaviour
- Events go to a separate calendar named **"Job Interviews"**, created once with `POST https://www.googleapis.com/calendar/v3/calendars` and saved in `settings`.
- Scope: `https://www.googleapis.com/auth/calendar.app.created` only (the app can manage only calendars it created, never the user's other events).
- **Incremental permission:** request the Calendar scope only the first time the user turns on "Add to Google Calendar" (Google Identity Services token client with `include_granted_scopes: true`). Drive sign-in stays unchanged.
- Each event:
  - Title: "Interview: <Company> – <Role> (<Stage>)"
  - Description: role, stage, LinkedIn link and follow-up link
  - `start` / `end` with the chosen `timeZone`; end = start + duration
  - `reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 30 }] }`. Google emails the connected account 30 minutes before, even when the app is closed.
- **Each round gets its own event.** Earlier rounds stay in the calendar as a record.
- Change the date, time, duration, time zone, company or role → `PATCH` that round's event. Switch turned off or **Remove date** → delete the event. Change the stage → update the title of the upcoming event *(this last part is not built)*.
- Move the job to **Rejected** or delete the job → delete its **upcoming** events (past ones stay).
- Move to **On Hold** → if an upcoming event exists, ask "Remove the upcoming interview from your calendar?" (Yes / No).
- Move to **Offer** → keep events.
- **One-way sync:** the app updates Google Calendar; changes made directly in Google Calendar are not read back.
- If not connected, the token expired, or a call fails: keep the date, mark it not synced, and show "Not synced · Reconnect" on the card with a retry, instead of failing silently. A synced card shows "In Google Calendar". Deletes that can't be done yet are queued and announced above the board. Everything waiting is retried when Calendar access becomes available.

### Settings and fallback
- The Google panel shows whether Calendar access is allowed. The earlier **"Use Google Calendar for interviews"** toggle was removed on 4 Dec 2026, because the switch is now always shown and permission is asked only when it is turned on.
- **Download .ics** creates a standard calendar file with a 30-minute `VALARM` reminder that works in Google, Outlook or Apple Calendar without any Google permission.

---

## 10. Google Drive: resumes & backup

### Authentication
- A **Connect Google Drive** button signs in with **Google Identity Services** (token client, popup flow), using two scopes:
  - `https://www.googleapis.com/auth/drive.file` (the app sees only files it created)
  - `https://www.googleapis.com/auth/userinfo.email` (to show the connected account)
- The Calendar scope is added later, only if the user turns on Google Calendar (§9).
- After sign-in, show **"Connected as <email>"** in the Google Drive, Calendar & Resumes panel.
- Sign-in or Drive errors (popup blocked, access denied, `origin_mismatch`, network) show a clear, plain-language message instead of failing silently.
- The Client ID comes from `import.meta.env.VITE_GOOGLE_CLIENT_ID`. **Never use the Client Secret.**
- Keep the access token **in memory only** (not in IndexedDB or localStorage). When it expires, ask the user to reconnect.
- Google’s sign-in script (`https://accounts.google.com/gsi/client`) loads only when the user opens the login page (§20), the Google panel or the Add/Edit form, opens an interview, or has Calendar changes waiting.
- **Disconnect** revokes the token. Reloading or closing the page also signs the user out, because the token is only in memory.
- **Login with Google** on the login page runs this same sign-in (§20). **Sign out** in the toolbar also revokes the token.
- Until Drive backup is built, the toolbar status button shows "Not connected", "Connected" or "Reconnect" (sign-in expired, or the page was reloaded after Google was connected in this session, §20).
- The code is in `src/google.js`.

### Drive folder
- On first connect, find or create the folder **`Job_Tracker_Resumes`** in My Drive and save its ID in `settings`.

### Resume upload
- **Upload** button next to "Resume used" in the Add/Edit form, and **Upload Resume** in the Google panel.
- Accept **PDF, DOC, DOCX up to 5 MB**; show a clear error for other files.
- Upload to `Job_Tracker_Resumes` with a multipart upload; save name, size, type, `driveFileId` and `webViewLink` in the `resumes` store.
- Not signed in: the button reads **"Connect Google Drive"** (or "Reconnect Google Drive") and starts sign-in. If the sign-in expires during an upload, the app asks to reconnect and then sends the same file.
- Progress shows the current step with a moving bar (no percentage). In the form, the new resume is selected in "Resume used", and Save waits until the upload ends.
- Every failure shows a visible message.
- The resume name defaults to the file name (without extension) and can be edited.
- Never store resume files in the Vite `public/` folder.

### Open / manage resumes
- A card with a resume shows a small pill: document icon + **"Resume added"**, never the file name. The file name is in its tooltip and `aria-label`. Clicking it opens the file in Google Drive (new tab). No resume, no pill. The form dropdown, Job Details table, Report and Google panel list still show the name.
- **Google Drive, Calendar & Resumes panel**, opened from the Drive status button in the toolbar:
  - "Connected as <email>" with the Drive folder path and **Disconnect**
  - Calendar access status
  - List of resumes showing type, size, upload date and "Used in X jobs", each with **Open in Drive**, **Rename** and **Delete**
  - Delete asks whether to remove it from the app only or from Drive too

### Job data backup & sync
- **Auto-backup** of all job data to `job-tracker-data.json` in the same Drive folder, a few seconds after changes stop.
- **Back up now** and **Restore from Drive** buttons in the panel. Restore asks before overwriting newer local data.
- Toolbar **Drive status button** shows the state: "Backed up 2m ago", "Backing up…" or "Not connected".
- Local JSON **Export / Import** stays as an offline backup.

### Offline / not connected
- The board, reports and follow-ups work fully without Google Drive.
- A button must never do nothing on click. Upload and backup buttons prompt the user to connect Google Drive, with a **Connect Google Drive** button.
- Until Drive backup is built, the backup buttons are disabled.

---

## 11. Tech stack & constraints

- **React 18+** with functional components and hooks
- **Vite** for build tooling
- **Tailwind CSS** for styling (clean, minimal UI)
- **`idb`** as the IndexedDB wrapper
- **`@dnd-kit/core`** for drag and drop
- **`framer-motion`** for spring animations and sheet/modal transitions
- **`lucide-react`** for clean, SF Symbols-like line icons
- **`react-router-dom`** for the Board and Report views
- **`jspdf`** + **`jspdf-autotable`** for the PDF report
- No backend or database server. Job data stays in IndexedDB. External services: Google (`drive.file` for resumes and backup, `userinfo.email` to show the account, optional `calendar.app.created` for interview events) and, optionally, the Telegram Bot API (§19). In production, Telegram goes through the server function `api/telegram.js`, so the bot token stays on the server (approved by the user on 5 Dec 2026, replacing the earlier "no proxy or server" rule).
- Google Calendar and Drive are called with `fetch` against their REST APIs using the in-memory access token. No extra Google client library.
- Responsive layout, usable on laptop and tablet.
- Tests: `npm test` runs `tests/*.test.mjs` with Node's built-in test runner (no test library). Browser checks use Playwright from outside the project; it is not a project dependency.

---

## 12. Environment & setup

`.env.local` (project root, never committed):

```
VITE_GOOGLE_CLIENT_ID=PASTE_YOUR_REAL_CLIENT_ID_HERE
VITE_TELEGRAM_BOT_TOKEN=...        # optional, §19
VITE_TELEGRAM_CHAT_ID=-100...      # optional, §19
VITE_TELEGRAM_LINK_BASE=https://t.me/c/...
VITE_TELEGRAM_AUTO_CHECK_MINUTES=15
```

Vite reads env files only from the project folder (`Job_Tracker`). A value in `AIProject/.env` is not picked up.

`.env.example` (committed, placeholder only):

```
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
VITE_TELEGRAM_BOT_TOKEN=your-bot-token-from-BotFather
VITE_TELEGRAM_CHAT_ID=-100xxxxxxxxxx
VITE_TELEGRAM_LINK_BASE=https://t.me/c/xxxxxxxxxx
VITE_TELEGRAM_AUTO_CHECK_MINUTES=15
```

- `.env.example` exists since 5 Dec 2026, but the `.env*` rule in `.gitignore` also ignores it. It is committed only once `!.env.example` is added to `.gitignore` (open decision, §18).
- **Every `VITE_*` value is copied into the JavaScript the browser downloads.** A build made with `VITE_TELEGRAM_BOT_TOKEN` set contains the token in plain text (a local `dist/` does). **Never** add `VITE_TELEGRAM_BOT_TOKEN` to Vercel: anyone opening the site could read it.
- **Vercel → Environment Variables (Production), set 5 Dec 2026:**
  - `TELEGRAM_BOT_TOKEN` (Secret, server-only) and `TELEGRAM_CHAT_ID`: read only by `api/telegram.js`, never put into the page.
  - `VITE_TELEGRAM_API=/api/telegram`, `VITE_TELEGRAM_CHAT_ID`, `VITE_TELEGRAM_LINK_BASE`, `VITE_TELEGRAM_AUTO_CHECK_MINUTES`: not secret; they tell the page to use the server function.
- `VITE_TELEGRAM_API` is set in Vercel only. Locally the page uses the token from `.env.local` directly.
- Process environment variables override `.env.local`, including empty values. Test servers use this to run with a fake or empty token.

`vite.config.js` locks the port so the Google authorized origin always matches:

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 6266, strictPort: true },
})
```

- `.gitignore` must include `node_modules`, `dist` and `*.local`.
- `vercel.json` rewrites every path except `/api/…` to `index.html` (`"/((?!api/).*)"`), so refreshing `/report` works and the server function is reachable.
- `.vercelignore` keeps `docs` out of the Vercel upload. Vercel's own default ignore list already leaves out `.env.local`, `.env.*.local`, `.vercel` and `node_modules`. `dist/` **is** uploaded, so it must not contain a token when deploying (§16).
- Google Cloud authorized JavaScript origins: `http://localhost:6266` and `https://jafar-job-tracker.vercel.app`, exact match, no trailing slash.
- Google Cloud: **Google Drive API** and **Google Calendar API** must be enabled.
- Google Cloud **Data Access** must list `.../auth/drive.file`, `.../auth/userinfo.email` and `.../auth/calendar.app.created` (`.../auth/userinfo.profile` is optional).
- Test user: the Gmail used to sign in must be listed under Audience → Test users. That inbox receives the interview reminder emails.
- If Google sign-in shows `origin_mismatch`, the address in the browser is not listed exactly. The "error details" link on Google's error page shows the origin it received.
- When deploying: add the Vercel URL to the Google client's authorized JavaScript origins, and set `VITE_GOOGLE_CLIENT_ID` in Vercel → Project → Environment Variables.

---

## 13. UI / UX & visual design

### General
- Clean, professional look inspired by **Apple's iOS 27 / macOS Liquid Glass** design language (glossy, translucent, layered), not a flat web dashboard.
- Each column scrolls independently.
- Cards have a glowing left-edge accent in their status colour.
- **Company and Role are required** in New Job, Edit Job and quick add. Spaces are trimmed; whitespace only counts as empty. **Save is disabled** until both are filled, Enter cannot save, and a touched empty field shows "Company is required" / "Role is required". Existing jobs with an empty value still load; editing one requires both.

### Glass material
- All surfaces (toolbar, columns, cards, modals) are **frosted translucent glass**: `backdrop-filter` blur with saturation boost and semi-transparent fills.
- **Glossy iOS 27 finish:** a soft top highlight, bright 1px edges, soft shadows, and a **Liquid Glass reflection** that follows the mouse across the toolbar, Summary, columns, cards and report panels.
- **Dark mode is vivid:** coloured glows, gradient titles and a rainbow edge under the toolbar and report header.
- **Light mode is calm** *(changed 4 Dec 2026 after user feedback: the brighter version was distracting)*: pastel colour, light tints, dark titles, white iOS segmented thumbs, an iOS-blue primary button, no rainbow edge.
- The style layer is `src/vibrant.css`, loaded after `src/styles.css`. Light-mode calming is its section scoped to `:root:not([data-theme='dark'])`.

### Live background
- 6 large, heavily blurred **colour blobs** that slowly drift and change shape. Light mode uses pastels drifting more slowly (44–52 s).
- **No bubbles or orbs** *(removed 4 Dec 2026 at the user's request)*.
- Dark mode adds a drifting **aurora** of soft colour bands over a near-black violet base.
- A soft **spotlight that follows the mouse**, **parallax** between blob layers, and a slow **glossy light sweep** about every 11 s (fainter in light mode).
- Mouse tracking throttled with `requestAnimationFrame`.
- All motion stops when `prefers-reduced-motion` is on.

### Shape & typography
- Rounded corners: cards `20px`, columns `24px`, modals/sheets `28px`; buttons and inputs fully pill-shaped.
- Font stack: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "Segoe UI", sans-serif`.
- iOS **Large Title** for the app header (bold, about 34px), muted grey secondary text, tight letter-spacing.

### Status colours (Apple system palette, as tinted glass)

| Column | Colour |
|---|---|
| Wishlist | Purple `#BF5AF2` |
| Applied | Blue `#0A84FF` |
| Follow-up | Orange `#FF9F0A` |
| Interview | Teal `#64D2FF` |
| Offer | Green `#30D158` |
| Rejected | Red `#FF453A` |

Used as the glowing left-border accent and soft tint on cards, a coloured top edge, tint and header glow on each column, a solid gradient pill for the column count, and tinted Summary tiles. In charts, always label bars with the stage name and count, so colour is never the only signal.

### Components
- **Toolbar:** sticky translucent top bar with the app title, search, sort control, theme toggle, **Import**, **Export**, the **Google Drive status button**, **Report**, **Sign out** (§20) and an **Add Job** button.
- **Search:** Spotlight-style pill with a magnifier icon and a `⌘K` / `Ctrl+K` shortcut to focus.
- **Sort:** iOS segmented control (**Newest | Oldest**) with a sliding selection.
- **Theme toggle:** iOS-style switch (green when on) or sun/moon button.
- **Cards:** company, role, "Resume added" pill, salary, "X days ago" and a LinkedIn icon button.
  - Interview cards add a **stage pill** (click it to change the sub-stage from a small menu; On Hold shows a grey pause icon) and, below it, the interview date box or an "Add date" button.
  - Follow-up cards add the Pending badge, source chip and latest comment.
  - Cards added from Telegram with missing details show an amber **"Needs details"** pill (§19).
  - Hover lifts the card (`scale 1.02`, 3px up) with a shadow in its status colour; press scales to `0.98`.
- **Summary strip:** glass panel with the period segmented control, date range, 6 tiles and View Report. Each tile has a coloured gradient fill and icon, the number pops when it changes, and Response rate has a progress bar.
- **Add/Edit form:** iOS **bottom sheet** on tablet (slides up, with a grabber) and a centred glass modal on laptop; the backdrop dims and blurs the board.
  - Header: **Cancel / New Job (or Edit Job) / Save**.
  - Inputs grouped like iOS Settings (inset grouped rows with hairline separators).
  - Rows: Company, Role, LinkedIn URL, Follow-up link (with the detected source chip), Follow-up since (once a link is entered), Resume used (dropdown + Upload), Date applied, Salary, Status (segmented control), Interview stage (only when Status is Interview), Interview date / Time / Time zone (only when Status is Interview, optional), Add to Google Calendar switch (off by default), Notes.
- **Follow-up pop-up** and **Interview pop-up:** centred glass dialogs over a dimmed board (§8, §9).
- **Google Drive, Calendar & Resumes panel:** centred glass panel (§10). It is also the app's settings panel: a **Telegram** section sits at the bottom, after Backup (§19).
- **Delete confirmation:** iOS alert with a red destructive **Delete** and a bold **Cancel**.
- **Buttons:** primary = glossy pill (iOS blue in light mode, violet-to-blue in dark) with a light sweep on hover; secondary = glass pill that lifts on hover; destructive = red text / pill. Segmented controls have a white thumb in light mode and a gradient thumb in dark.
- **Floating action button:** round glass "+" bottom-right on tablet for quick add.
- **Empty states:** soft icon plus one line of muted text in empty columns ("Drop jobs here"), including an empty Interview column.

### Motion
- Spring-based animations with `framer-motion`: sheets slide up, modals scale in from 0.95, cards animate into position when reordered.
- While dragging, the card lifts with a bigger shadow and a slight tilt; the target column glows in its status colour.
- Cards fade up as they appear and report bars grow in. **Dark mode only:** column dots send out a ring, **Pending** badges of a week or more ripple, and empty-column messages float. Light mode has none of these.
- **Performance:** motion that repaints every frame (rainbow edge, title shimmer) runs a few times and rests, replaying on hover. Background and board motion pause while a pop-up is open. Prefer `transform` / `opacity` animations.
- Respect `prefers-reduced-motion` (no drift or springs; simple fades only).

### Light & dark mode
- **Light:** frosted white glass over a soft pastel gradient; easy on the eyes.
- **Dark:** smoky violet-graphite glass over a deep navy / violet / teal gradient, with neon column edges.
- Default to the system setting (`prefers-color-scheme`), with a manual toggle saved in IndexedDB.

### Readability & fallbacks
- Text contrast at WCAG AA or better on glass (add a slightly more opaque fill behind text where needed).
- A solid semi-opaque fallback for browsers without `backdrop-filter`.

---

## 14. Design screens & walkthrough (`docs/design/`)

Screens are captured from the running app with **demo data only** (fictional companies, no real personal data).

| File | Screen |
|---|---|
| `01_Board_Light.png` | Board, light mode |
| `02_Board_Dark.png` | Board, dark mode |
| `03_Add_Edit_Form.png` | Add / Edit job sheet |
| `03b_Delete_Confirmation.png` | Delete confirmation |
| `04_Follow_Up_Popup.png` | Follow-up pop-up |
| `05_Stage_Menu.png` | Interview stage menu |
| `06_Interview_Popup.png` | Interview pop-up |
| `07_Google_Panel.png` | Google Drive, Calendar & Resumes panel |
| `08_Report.png` | Report page |

- `Job_Tracker_Walkthrough.pdf`: one page per screen, each with a short caption explaining the feature.
- `docs/design/README.md`: one line per screen.
- `docs/design/previous_2026-12-03/`: the screens, PDF and README from before the vibrant restyle.
- When screens change, regenerate the images, the PDF and the README together.
- Keep `docs` out of the Vercel upload (`.vercelignore`).
- Not regenerated for Telegram leads (5 Dec 2026): `07_Google_Panel.png` no longer shows the whole panel (the Telegram section is missing) and the Wishlist cards don't show the "Needs details" pill. Regenerate only when the user asks.

---

## 15. Checks before deploying

All must pass. If any fails, stop and report; don't deploy.

1. `npm run build` finishes with **no errors**. (The "chunks larger than 500 kB" warning is old and expected.)
2. `npm test` passes, and all automatic acceptance tests **pass** (§17).
3. On `http://localhost:6266`:
   - Existing jobs are still there.
   - Add, edit, delete and drag still work.
   - "Add date" appears on Interview cards and opens the pop-up.
   - Clicking Date opens a calendar; clicking Time opens a time picker.
   - A saved interview date shows on the card and stays after a page refresh.
   - The Telegram section works, or shows "Telegram not configured".
   - No console errors.
4. Browser tests never use the real bot token: start the test server with a fake token (or empty values) and answer every `api.telegram.org` request with a mock. A real check would confirm (consume) real posts in a throwaway browser.
5. Stop every test server afterwards and confirm port 6266 is free; a leftover server makes later results invalid.

---

## 16. Deploy to Vercel

Only when the user says **"deploy"**.

1. Before uploading:
   - Confirm `.env.local` stays out of the upload (Vercel's default ignore list covers it).
   - Rebuild `dist/` without the token (`VITE_TELEGRAM_BOT_TOKEN= VITE_TELEGRAM_CHAT_ID= VITE_TELEGRAM_LINK_BASE= npm run build`), because `dist/` is uploaded. Check that no uploadable file contains a token pattern (digits, a colon, then 35 letters/digits/`-`/`_`); the fake token in `tests/` is the only expected match.
   - List Vercel's environment variable **names** (`vercel env ls`): `TELEGRAM_BOT_TOKEN` must be a Secret and `VITE_TELEGRAM_BOT_TOKEN` must not exist. Don't change them unless the user asks.
2. From the project folder, run `vercel deploy --prod` (remote build only; never deploy a locally built `dist`, never `--prebuilt`).
2. **Don't change** Vercel project settings, the domain or environment variables. Don't create a new Vercel project. `VITE_GOOGLE_CLIENT_ID` is set in Vercel for Production (added 4 Dec 2026, §12).
3. The production URL must be **https://jafar-job-tracker.vercel.app**. If the CLI shows a different "Aliased" URL, stop and report it.
4. Git: don't commit, push or switch branches unless the user asks. (An earlier checklist merged `feature/interview-calendar` into `main` before deploying. Only do that when the user asks for it.)

### After deploying, check and report
- https://jafar-job-tracker.vercel.app loads with no console errors.
- Refreshing on `/report` still loads (no 404).
- Interview cards show "Add date"; the date and time pickers open.
- Download **every** live JavaScript file and search them for the token pattern. Report only Pass/Fail and never print a match. If a token is found, run `vercel rollback` at once and tell the user to revoke the token in BotFather. Note: `vercel.json` rewrites unknown paths to `index.html` with status 200, so take chunk names from the live files themselves and discard any "JS" download that is really HTML.
- The Telegram section shows "Watching your Telegram channel", "Kept on the server" and a "Last checked" time; the page calls only `/api/telegram`, never `api.telegram.org`.
- `GET /api/telegram?method=getUpdates` answers `ok` with no token in the response; `?method=deleteWebhook` is refused (400).
- Mark Google sign-in, Drive, Calendar and the real Telegram check as **"Needs manual test"**. The user tests them.

### If something breaks after deploy
- Roll back immediately to the previous working deployment: `vercel rollback`.
- Report what failed. Don't attempt more fixes without asking.

### Report back
- Files changed, each with a one-line reason
- Build result and each check (Pass / Fail)
- Live URL
- Confirmation that nothing was pushed to GitHub

---

## 17. Acceptance checklist

- [ ] Add, edit, delete and drag jobs; data is still there after a page refresh
- [ ] Every column move adds a status history entry
- [ ] Dragging a job into Interview places it under Scheduled; changing the stage from the card pill, the form or by dragging between sub-sections is saved and logged
- [ ] Sub-section counts are correct; On Hold shows the pause icon; Report shows the Interview by Stage table
- [ ] An empty Interview column shows "Drop jobs here" and no stage headings; only stages with jobs show a heading; "Stages ▾" shows all 7 and the choice survives a refresh
- [ ] Interview date and Time show calendar / clock icons that open the pickers
- [ ] Upload and Upload Resume never do nothing on click
- [ ] Save stays disabled until Company and Role have more than spaces
- [ ] Summary strip counts change correctly for Today / This Week / This Month (week starts Monday)
- [ ] Report filters, Apply and Reset work; tables sort; Export PDF downloads a file
- [ ] Adding a Gmail / Naukri / LinkedIn link shows the right chip and starts the Pending count at "Today"
- [ ] Setting Follow-up since to 10 days ago shows "Pending · 1 week+"; a future date is not allowed
- [ ] A job added today with Date applied 15 days ago appears in reports under that past date, not today
- [ ] Pending badge text and colour change at 3, 7 and 14 days
- [ ] Clicking the badge opens the pop-up; Add comment updates the Activity timeline and the card
- [ ] Moving a job to Rejected removes the badge and shows "Follow-up closed automatically"
- [ ] Interview date is optional: a job can sit in any sub-stage with no date; On Hold has no "Add date"
- [ ] "Add date" works on a card created directly in Interview and on a card moved into Interview
- [ ] Date picker blocks past days; time is pre-filled with the next half hour; time zone comes from the computer; duration defaults to 30 minutes
- [ ] A past date/time shows "Pick a future date and time" and disables Save
- [ ] A date in another time zone shows both times on the card (e.g. "3:00 PM GST" and "= 4:30 PM IST")
- [ ] The saved interview date shows on the card and stays after a page refresh
- [ ] With "Add to Google Calendar" off, nothing is sent to Google and the card shows "Not in calendar"
- [ ] Turning it on for the first time asks for Calendar permission once, creates the "Job Interviews" calendar and adds the event with an email reminder 30 minutes before
- [ ] Changing the date moves the event; moving to the next round creates a new event and keeps the old one; Rejected or delete removes upcoming events; On Hold asks first
- [ ] Download .ics opens correctly in Google Calendar
- [ ] JSON Export / Import includes interviews and follow-up logs; old data without them still loads
- [ ] Connect Google Drive shows "Connected as <email>"; a blocked popup or sign-in error shows a clear message
- [ ] Connect Google Drive, upload a resume (PDF/DOC/DOCX ≤ 5 MB), open, rename and delete it
- [ ] Back up now and Restore from Drive work; the status button shows the last backup time
- [ ] The app works with Google Drive disconnected
- [ ] Light and dark mode are both readable; animations stop with "Reduce motion" on
- [ ] Runs on `http://localhost:6266`; `/report` survives a refresh on Vercel; the Client Secret appears nowhere in the code
- [ ] Telegram not configured: no Telegram requests, no Telegram timers, no console errors; "Telegram not configured" only in its settings section
- [ ] The Workable sample caption becomes "Accurant International / Remote QA Engineer In India" in Wishlist, with the link in the URL field and no follow-up
- [ ] An image-only post becomes a "Needs details" card with the t.me message link; editing both fields removes the badge
- [ ] Hidden links (`text_link`) are found; several links give one card; edited posts, plain chat and other chats are ignored; duplicates are skipped
- [ ] A backlog of more than 100 updates is read in full; the offset is saved only after the cards are written
- [ ] 401 and 409 pause checking and show the error; Delete webhook only after confirmation; 429 waits `retry_after`; network errors and `migrate_to_chat_id` are handled
- [ ] Detect chat sends no offset and changes nothing
- [ ] Two tabs never poll at the same time (no 409)
- [ ] Export carries the Telegram job fields but never the token or Telegram settings; old export files still import
- [ ] The live JavaScript contains no bot token
- [ ] Production: posts arrive through `/api/telegram`; requests carry no token and no offset; the same posts on a later check add no duplicates; Settings shows "Kept on the server"

---

## 18. Current status (6 Dec 2026)

### Live release
- https://jafar-job-tracker.vercel.app, deployed **6 Dec 2026, 4:09 PM IST** (`jafar-job-tracker-p8gs6oh50`): the **Login page** (§20). Database version 2, Telegram code unchanged. Verified before deploy: build, `npm test` 37/37, 63 login/feature browser checks and 19 interview/Telegram checks (direct, server and not-configured modes). Verified live: 17 unmocked checks, the 63-check login suite with Google mocked, no token in any of the 6 live JavaScript files, `/api/telegram` ok with `no-store` and no token, `deleteWebhook` refused (400), `/`, `/login`, `/report` load directly.
- Previous release, for `vercel rollback`: `jafar-job-tracker-p0c9lyh5k` (5 Dec, 6:13 PM IST, no login page).
- Found while verifying (not caused by the login, not fixed): when the page is loaded twice within about a second, the second load can skip its Telegram check, because the first page still holds the one-tab lock (§19). It catches up when the tab is shown again (verified live: 0 → 28 cards) or at the next auto-check. The previous release behaves the same.

### Earlier releases
- https://jafar-job-tracker.vercel.app, deployed **5 Dec 2026, 6:13 PM IST** (`jafar-job-tracker-p0c9lyh5k`). Two fixes on top of 6:00 PM:
  - **Seen-mark tied to the channel** (6:10 PM, `aoz41x1xb`): a browser that had checked while the old channel id was set had marked the 13 "Wishlist" posts as seen and never added them (the user's Chrome). The saved offset now stores its chat id and is ignored after a change of channel (or when it has none). Verified live with Chrome's state recreated: 13 cards on the first load, existing jobs untouched, no duplicates.
  - **Cut-short reads** (6:13 PM): when two requests reach Telegram at the same moment, the others get only the oldest post. The function now compares with `getWebhookInfo`'s `pending_update_count` and reads again (up to 3 reads, short random wait). Live: 4 simultaneous requests went from 3-in-4 short to 1-in-4; a short read is caught up on the next check.
  - Verified: 37/37 tests, 91/91 browser checks, no token in the live JavaScript or the function's replies.
- Before that: `jafar-job-tracker-6r1zxcszf` (6:00 PM IST): Role and Company are now filled from each job page's title (read by the server function), plus two link fixes. On the 13 real posts, cards needing details dropped from 12 to 3 (a t.me-only post and two general careers pages). Verified: 35/35 tests, 91/91 browser checks, no token in the live JavaScript or the function's reply, no console errors.
- Before that: `jafar-job-tracker-fee0upx06` (5:51 PM IST), reading the **"Wishlist" channel** (`-1005879805844`, link base `https://t.me/c/5879805844`), where the bot is an admin. Verified: all 13 waiting posts became Wishlist cards in a test browser (12 marked "Needs details"); no console errors; no token in the live JavaScript.
- Before that: `jafar-job-tracker-g64uj28sa` (5:37 PM IST). Telegram leads **live in production** through the server function `api/telegram.js` (open, read-only; chosen by the user). The bot token is a Vercel Secret and never reaches the browser.
- Previous releases, for `vercel rollback`: `jafar-job-tracker-aoz41x1xb` (no re-read), `jafar-job-tracker-6r1zxcszf` (seen-mark not tied to the channel), `jafar-job-tracker-fee0upx06` (no page titles), `jafar-job-tracker-g64uj28sa` (same code, old channel id), `jafar-job-tracker-5cky1v2oq` (5 Dec, 5:01 PM IST; Telegram built but off in production), then `jafar-job-tracker-4etk2rlg5` (4 Dec, 7:10 AM IST; calm light mode), `jafar-job-tracker-c1ejf87po` (4 Dec, 1:46 AM IST), `jafar-job-tracker-q0820v6b4` (before the restyle). All use database version 2. Rolling back doesn't remove the Vercel environment variables.
- Don't go back to the 10:10 PM release of 3 Dec (`jafar-job-tracker-r19coso1i`): it opens database version 1, so jobs would not load in browsers already on version 2.
- Git: commit `1be82d5` (Telegram leads) is pushed to branch `telegram-integration`; the pull request to `main` is not created yet (GitHub CLI not signed in). The production-mode changes (`api/telegram.js`, `vercel.json`, hook, tests, this file) are **not committed** yet.

### Verification (5 Dec 2026)
- **Before deploying, all Pass:** `npm run build`; `npm test` 29/29 (mocked Telegram, including the server function); 91 browser checks on `http://localhost:6266` with a fake token and mocked Telegram and Google (Telegram flows, production mode through a mocked `/api/telegram`, not configured, token without chat id, §15 checks, Export/Import, two tabs).
- **Upload, Pass:** `.env.local` excluded by Vercel's defaults; `dist/` rebuilt without the token; `TELEGRAM_BOT_TOKEN` stored as a Secret; no `VITE_TELEGRAM_BOT_TOKEN` in Vercel.
- **Live site, all Pass:** alias is https://jafar-job-tracker.vercel.app; no token in any of the 6 live JavaScript files or in the function's response; `/api/telegram` answers `ok` with `Cache-Control: no-store`; `deleteWebhook` refused; `/` and `/report` (direct visit) load with no console errors; Interview "Add date" and the pickers work; Telegram section shows "Watching your Telegram channel", "Kept on the server" and a "Last checked" time; the page never calls Telegram directly.
- Telegram diagnostics (read-only, 5 Dec): the token is valid (bot `@jafar_02bot`), no webhook is set, the chat id matches the link base, but the bot was not a member of the first configured channel (`-1003589081553`); it is an admin of the "Wishlist" channel (`-1005879805844`), so Vercel was switched to that channel at 5:51 PM. `.env.local` still has the old id (the user updates it).
- Telegram's Bot API allows browser calls for plain GET requests (`access-control-allow-origin: *`) but answers preflight requests with 501, so the app sends only plain GETs with query parameters.
- Earlier (4 Dec): 40 app checks, 71 upload/Calendar/required-field checks, 53 feature checks, 18 sign-in checks, 16 resume-pill checks, 18 look-and-motion checks; contrast of 66 sampled texts meets WCAG AA (pop-ups not sampled).
- **Needs manual test:** a real post arriving after the bot is added as an admin; real Google sign-in, Drive and Calendar; how both themes look and feel; the user's own saved jobs; Safari.
- Each browser keeps its own job list (IndexedDB per browser). `open <url>` on this Mac opens **Safari** (no default browser set); the user's real data is in **Chrome**.
- Test notes: in a 1440 px window the six columns are wider than the screen and dragging near an edge scrolls the board; tests use 1920 px or reset the scroll. Known limit: reloading within a few milliseconds of clicking "Stages ▾" can lose that choice. Node 26's `fetch` can fail on localhost sockets (`setTypeOfService EINVAL`); test scripts use `node:http` for health checks.

### Configuration
- `VITE_GOOGLE_CLIENT_ID` is set in `Job_Tracker/.env.local` and in Vercel (Production).
- The four `VITE_TELEGRAM_*` values are set in `Job_Tracker/.env.local` (local, direct mode).
- Vercel Production has `TELEGRAM_BOT_TOKEN` (Secret), `TELEGRAM_CHAT_ID`, `VITE_TELEGRAM_API`, `VITE_TELEGRAM_CHAT_ID`, `VITE_TELEGRAM_LINK_BASE`, `VITE_TELEGRAM_AUTO_CHECK_MINUTES` (§12).
- **Don't run the local Telegram check while production is live:** the local app confirms posts on Telegram, after which production never sees them. Remove `VITE_TELEGRAM_BOT_TOKEN` from `.env.local` (or don't open the local app) to keep only production reading.
- `.vercelignore` lists only `docs`; Vercel's defaults cover `.env.local`.
- The Google Cloud settings in §12 (Drive API, Calendar API, scopes, test user) have not been checked.

### Built
- Board, Summary strip, Interview sub-stages, "Stages ▾" toggle and stage menu
- Follow-up tracker
- Interview dates with calendar / clock icons and `.ics` download
- Add/Edit sheet with required Company and Role, and iOS alerts
- Report page with PDF export
- Calm light and vivid dark themes, live background, JSON export/import
- Google sign-in, resume upload to `Job_Tracker_Resumes`, and Calendar sync (create, update, delete, On Hold question, retry)
- Telegram leads (§19): automatic Wishlist cards, "Needs details" badge, Telegram settings section, `npm test`; live in production through `api/telegram.js`
- `.env.example` (ignored by Git until `!.env.example` is added to `.gitignore`)

### Not built yet
- Drive backup / restore.
- Deleting a resume from Google Drive (the option is disabled).
- Updating an event title when only the interview stage changes (§9).
- A favicon (local servers report a 404 for `/favicon.ico`).

### Open decisions (waiting for the user)
1. *(Decided 5 Dec 2026: production through an open, read-only server function.)*
2. **`.env.example` in Git.** Add `!.env.example` to `.gitignore` so it can be committed.
3. **Link icon on cards.** The "LinkedIn URL" field accepts any link, but cards always show a LinkedIn icon labelled "Open LinkedIn job", which mislabels Workable, Lever and t.me links. Proposed fix: LinkedIn icon only for linkedin.com, otherwise a plain link icon labelled "Open job link". Not applied.

### Design screens
- Regenerated from the live site on 4 Dec 2026 with fictional demo data (§14). `07_Google_Panel.png` shows the not-connected state and does not include the Telegram section (5 Dec).

### Differences from §11
- Styling is plain CSS, not Tailwind.
- `framer-motion` animates pop-ups in, but not out.

---

## 19. Telegram leads (added 5 Dec 2026)

Job posts in the user's **private Telegram channel** are added to **Wishlist** automatically, with no Add/Save step. The bot must be an admin of the channel. Code: `src/telegram.js` (logic, no React), `src/useTelegram.js` (timers and wiring), `src/TelegramSection.jsx` (settings), `api/telegram.js` (production server function). Tests: `tests/telegram.test.mjs`.

### Two modes
- **Local (direct):** with `VITE_TELEGRAM_BOT_TOKEN` in `.env.local`, the page calls the Bot API itself, with offsets (posts are confirmed on Telegram once saved). Everything below applies.
- **Production (server function, since 5 Dec 2026):** with no token in the page and `VITE_TELEGRAM_API=/api/telegram`, the page calls `GET /api/telegram?method=getUpdates`. The function holds `TELEGRAM_BOT_TOKEN` (Secret) and `TELEGRAM_CHAT_ID`, and:
  - is **read-only**: it never sends an offset, so it never confirms or deletes posts, and its public address can't be used to remove them. Telegram drops posts after about 24 hours on its own.
  - allows only `GET` and `getUpdates` (anything else → 400/405); answers 503 when not set up; `Cache-Control: no-store`.
  - returns only posts from the configured chat, trimmed to the fields the app reads (no file ids, no author details beyond the forwarded-from name). Other updates return only their `update_id`.
  - retries a 409 caused by two readers at the same moment (up to 2 times), and reads again when fewer posts came back than `getWebhookInfo` reports waiting (Telegram cuts simultaneous reads short); passes 429 `retry_after` and `migrate_to_chat_id` through; removes the token from every error.
  - The page keeps the saved offset only as a "seen up to here" mark, stored with its chat id (`telegram.chatId`) and ignored after a change of channel: it skips posts it has already handled, reads one page per check (up to 100 waiting posts), and never pauses on a 409 unless a webhook causes it. **Detect chat** and **Delete webhook** are not available in this mode. Settings show "Kept on the server".
  - Open by the user's choice: anyone who finds the address can read the channel's job posts from the last 24 hours; the token stays secret.
  - **Job page titles (since 5 Dec 2026, 6:00 PM):** for each post with a job link (tracking removed), the function reads the page's `<title>`, `og:title` and `og:site_name`: 4 s timeout, at most ~400 KB, HTML only, up to 50 pages per call, 8 at a time, never `localhost` or private-network addresses. Links come only from the channel, never from the request. The page then fills Role and Company from formats such as "Job Application for *Role* at *Company*" (Greenhouse), "*Role* @ *Company*" (Ashby, Deel), "*Role* - *Company*" (Workable), og:title + site name (SmartRecruiters) and "*Company* hiring *Role* in …" (LinkedIn). A general careers page gives the company only.
  - Order for each field: a "Company:"/"Role:" line in the post → the job page title → the link → the hiring platform.
  - Telegram cards that still say "Needs details" are filled in on later checks when the page gives the missing value; only fields that still read exactly "Needs details" change, never typed text.
- Local and production must not both read: local confirmations remove posts before production sees them.

### Configuration
- `VITE_TELEGRAM_BOT_TOKEN`, `VITE_TELEGRAM_CHAT_ID` (e.g. `-100…`), `VITE_TELEGRAM_LINK_BASE` (e.g. `https://t.me/c/<id>`), `VITE_TELEGRAM_AUTO_CHECK_MINUTES` (default 15), read with `import.meta.env`.
- **Fully off when the token or the chat id is missing:** no network calls, no timers, no console errors; "Telegram not configured" shows only in the Telegram settings section. Everything else behaves exactly as before.
- Token: never logged, stored, exported or backed up. Settings show "Using token from environment". With no env token, a token can be pasted in Settings and is kept in memory for the session only. Every error text replaces `/bot<token>/` with `/bot***/`.

### Checking
- `getUpdates` with `offset`, `limit=100`, `timeout=0` and `allowed_updates=["message","channel_post"]`. `channel_post` is treated exactly like `message`. Edited posts are ignored. Only posts from the configured chat (or its migrated supergroup) are read.
- Runs on app load, when the tab becomes visible again, and every N minutes while the app is open (**Auto-check:** Off / 5 / 15 / 30; saved in settings and overriding the env default). Never two checks at once; timers are cleared on unmount.
- **One tab at a time:** each check runs inside `navigator.locks.request(..., { ifAvailable: true })`; without Web Locks, a timestamped lease in the settings store. A second tab skips silently; no 409.
- **Order:** fetch a page of updates → write all new cards to IndexedDB → only then save the new offset. Repeat while 100 updates come back, so a backlog is read in full. A failure between the two steps repeats the page; duplicates are skipped.
- **Errors:** 401 (or 404) and 409 pause the timer and show the error in Settings. A 409 caused by a webhook offers **Delete webhook…**, which runs only after confirmation. 429 waits `retry_after` and then retries. Network errors and empty results are handled. `migrate_to_chat_id` (group → supergroup) is saved and the new chat is read; Settings asks to update `VITE_TELEGRAM_CHAT_ID`.
- **Detect chat** calls `getUpdates` without an offset, lists the chats seen (title, type, id) and confirms or processes nothing.
- First run imports the posts Telegram still holds (about the last 24 hours) once. Telegram keeps updates for about 24 hours, so the app must be opened at least once a day.

### Which posts become cards
- A **job lead** has a URL, a "Company" / "Role" / "Job Title" line, or an image. Plain chat messages are ignored.
- **Links:** from the text and from `url` and `text_link` (hidden hyperlink) entities. Several links → **one** card with the first non-Telegram link. `utm_*` parameters are stripped.
- **Company and Role:** from "Company:" / "Client:" / "Role:" / "Job Title:" lines (a leading emoji or bullet is allowed); in production next from the job page title (see "Two modes"); else from the link slug, split on `-at-` (e.g. `.../remote-qa-engineer-in-india-at-accurant-international` → Role "Remote QA Engineer In India", Company "Accurant International"), dropping id-like parts and title-casing (QA, SDET and similar stay upper case; on boards such as Ashby, Deel, Lever and Greenhouse the company segment of the link is never used as the role); else the company from the hiring platform's subdomain or first path segment (Freshteam, Workable, Lever, Greenhouse, Ashby and others). A subdomain such as `remotestar-team` gives "Remotestar", because the capital S can't be inferred. Filler captions such as "Photo from <name>" are ignored.
- **URL field** (the existing LinkedIn URL field) = the job link; with no link, `VITE_TELEGRAM_LINK_BASE/<message_id>`. The Follow-up link and Follow-up since are **never** filled, so no Pending badge appears on Wishlist cards (§8).
- **Salary** only from a "Salary" line. **Resume used** = None. **Status** = Wishlist. Date applied and the first history entry are the same as for a job added from the form.
- **Notes** = "Source: Telegram channel" (or "Source: <forwarded-from name> (Telegram)") plus the first 200 characters of the post.
- **Missing Company or Role** (e.g. an image-only post): the card is still created with "Needs details" in the missing field(s) and a **Needs details** badge. The badge disappears once both fields are saved with other text. Only Telegram cards bypass the required-field rule; the New Job / Edit Job / quick-add forms still require Company and Role.
- **Duplicates:** skipped when the normalised link (no tracking, no `www`, no trailing slash, no `#`) already exists; with no link, when the same `telegramMessageId` is stored.
- Telegram cards are normal cards: editable, draggable, deletable and counted in the Summary and Report.

### Settings section "Telegram" (bottom of the Google panel)
- Status ("Watching your Telegram channel", "Checking Telegram…", "Telegram paused" or "Telegram not configured"), **Detect chat** and **Check now** buttons.
- Bot token row ("Using token from environment", or a field to paste a token for the session).
- Auto-check segmented control: Off / 5 min / 15 min / 30 min.
- "Last checked: <time>" and "N added automatically · N need details".
- Errors appear in the section with the existing row-error style.

---

## 20. Login page (added 6 Dec 2026)

A login page in front of the Board and the Report. Design: the "Login page" artboard in the design canvas (https://claude.ai/artifact/CmiFUkKAN17FKUg3ZCaYGC), with a dark version that follows the app theme. Code: `src/LoginPage.jsx`, `src/login.css`, `src/session.js`; routes in `src/App.jsx`.

### Routes
- `/login` is the login page. `/` is the Dashboard (Board); `/report` is unchanged.
- Not logged in for this browser session: `/` and `/report` redirect to `/login`. Logged in: `/login` redirects to `/`.
- The flag is `sessionStorage` key **`jt_logged_in`**: `1` (logged in) or `google` (logged in, and Google was connected in this session). Not a credential. It ends when the tab closes. No new IndexedDB store or index; the database stays at version 2.
- `vercel.json` already rewrites every non-API path to `index.html`, so `/login`, `/` and `/report` load on refresh in production.

### Part 1: Username and password (dummy)
- Fields **Username**, **Password** and a **Submit** button; Enter also submits.
- Nothing is read, validated, stored or sent: any value, or empty fields, opens the Dashboard. The inputs have no `name` and the form never submits to a URL, so nothing typed reaches localStorage, sessionStorage, IndexedDB, logs, the address bar or Export.
- This login does **not** connect Google. The board works fully without it (§10).

### Part 2: Login with Google (real)
- **Login with Google** runs the existing connect flow in `src/google.js` (token client, pop-up), with the same scopes: `drive.file` and `userinfo.email`. Calendar stays incremental (§9). The Client Secret is never used.
- Google's script loads when the login page opens, so the pop-up isn't blocked.
- On success the `Job_Tracker_Resumes` folder is found or created in Drive (the login code passes no saved folder id and writes no settings; uploads save the id as before), then the Dashboard opens with the toolbar showing **Connected** and the panel **"Connected as <email>"**. Resume upload works without a second Connect click.
- On failure (pop-up blocked, access denied, pop-up closed / `origin_mismatch`, network, or the Drive folder can't be prepared) the user stays on `/login` with the plain-language message. If the folder step fails, the new token is revoked, so the toolbar never shows Connected after a failed login.

### Toolbar
- Google status button: dummy login → **Not connected**; Google login → **Connected** at once; failed or cancelled → never Connected; reload after a Google login → **Reconnect** (the token is gone); Disconnect or Sign out → **Not connected**.
- **Sign out**: clears `jt_logged_in`, revokes the Google token, closes any open pop-up and returns to `/login`. It never touches IndexedDB, localStorage or job data.

### Data safety
- The login code reads and writes only `jt_logged_in`. It never reads, writes, clears or deletes jobs, resumes or settings, and calls no `clear()`, `deleteDatabase()` or bulk delete.
- Telegram is unchanged: it keeps running as before, and its offset, server function and duplicate check are untouched.

### Status (6 Dec 2026)
- Built, checked and **deployed 6 Dec 2026, 4:09 PM IST** (`jafar-job-tracker-p8gs6oh50`, §18). **Not committed.**
- Known layout point: at 1440 px the toolbar was already full (1366 of 1368 px), so **Add Job** wraps onto a second row with Sign out added. At 1920 px it fits on one row.
- **Needs manual test:** real Google sign-in from the login page, and a real resume upload after it.

### Acceptance
- [ ] Signed out, the app opens `/login`; `/` and `/report` redirect there
- [ ] Submit with any text, or empty fields, opens the Dashboard
- [ ] Nothing typed is stored (IndexedDB, localStorage, sessionStorage, Export)
- [ ] Dummy login: toolbar "Not connected"; resume upload shows "Connect Google Drive", not a dead click
- [ ] Google login: toolbar "Connected", panel "Connected as <email>", no second Connect click
- [ ] After a Google login, a resume uploads to `Job_Tracker_Resumes`
- [ ] Blocked pop-up or denied access keeps the user on `/login` with a clear message
- [ ] Reload: still logged in for the session; toolbar shows "Reconnect"
- [ ] Sign out clears the flag and Google, returns to `/login`, all jobs still there
- [ ] All existing jobs identical before and after the whole login flow
- [ ] Light and dark login both readable
- [ ] `npm run build` and `npm test` pass; no console errors; no token in any built JavaScript
- [ ] Existing features still work: add, edit, delete, drag, Export/Import, Report, Telegram
