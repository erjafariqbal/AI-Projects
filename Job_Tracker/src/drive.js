// Resume files in the user's own Google Drive (Drive API v3, scope drive.file).
import { GoogleError, googleFetch } from './google'

const FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD_URL =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink'
const FOLDER_NAME = 'Job_Tracker_Resumes'
const FOLDER_TYPE = 'application/vnd.google-apps.folder'

const TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
export const RESUME_ACCEPT = ['.pdf', '.doc', '.docx', ...Object.values(TYPES)].join(',')
const MAX_BYTES = 5 * 1024 * 1024

const extension = name => name.slice(name.lastIndexOf('.') + 1).toLowerCase()

export function resumeFileError(file) {
  if (!file.name.includes('.') || !TYPES[extension(file.name)]) {
    return `“${file.name}” isn’t supported. Choose a PDF, DOC or DOCX file.`
  }
  if (file.size === 0) return `“${file.name}” is empty.`
  if (file.size > MAX_BYTES) {
    return `“${file.name}” is ${(file.size / 1048576).toFixed(2)} MB. The limit is 5 MB.`
  }
  return null
}

// The saved folder if it still exists, else the one found by name, else a new one.
export async function ensureFolder(savedId) {
  if (savedId) {
    try {
      const folder = await googleFetch(`${FILES_URL}/${encodeURIComponent(savedId)}?fields=id,trashed`)
      if (!folder.trashed) return folder.id
    } catch (error) {
      if (!(error instanceof GoogleError) || error.status !== 404) throw error
    }
  }
  const query = `name = '${FOLDER_NAME}' and mimeType = '${FOLDER_TYPE}' and 'root' in parents and trashed = false`
  const found = await googleFetch(`${FILES_URL}?q=${encodeURIComponent(query)}&fields=files(id)`)
  if (found.files?.length) return found.files[0].id
  const created = await googleFetch(`${FILES_URL}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_TYPE }),
  })
  return created.id
}

// Multipart upload: the file's details first, then its bytes. Returns the resume record.
export async function uploadResumeFile(file, folderId) {
  const mimeType = TYPES[extension(file.name)]
  const boundary = `job-tracker-${crypto.randomUUID()}`
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify({ name: file.name, mimeType, parents: [folderId] }),
    `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ])
  const saved = await googleFetch(UPLOAD_URL, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  return {
    id: crypto.randomUUID(),
    name: file.name.slice(0, file.name.lastIndexOf('.')) || file.name,
    fileName: file.name,
    fileType: saved.mimeType ?? mimeType,
    fileSize: Number(saved.size ?? file.size),
    driveFileId: saved.id,
    webViewLink: saved.webViewLink,
    uploadedAt: new Date().toISOString(),
  }
}
