# Job Tracker

A local-first job application tracker built with React and Vite, styled in an iOS / macOS "Liquid Glass" look. All data is stored in your browser (IndexedDB). There is no backend.

## Run locally

```bash
npm install
npm run dev   # http://localhost:6266
```

## Build

```bash
npm run build
```

## Features

- Kanban board: Wishlist, Applied, Follow-up, Interview, Offer, Rejected, with drag and drop
- Interview column grouped by stage (Scheduled, HR Round, First Round, Technical 1, Technical 2, On Hold, Final Round); change the stage from the card's stage pill, the form, or by dragging
- Optional interview date, time and time zone per round, with your local time shown when the zone differs and a `.ics` download (30-minute reminder)
- Follow-up tracker: paste a Gmail, Naukri or LinkedIn link to get a Pending badge that counts the days, plus a comment log; moving a job to Rejected closes it automatically
- Summary panel for Today / This Week / This Month, and a Report page (`/report`) with filters, tables, a chart and PDF export
- Search (⌘K / Ctrl+K), Newest / Oldest sort, light and dark mode
- Export and import JSON backups
- Google Drive, Calendar & Resumes panel (layout only: Google sign-in comes in a later update, so it shows "Not connected")

Data lives in the browser you use. Clearing site data deletes it, so export a backup regularly.

Design screens and a walkthrough PDF are in `docs/design/`.
