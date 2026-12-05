import { openDB } from 'idb'

// Version 2 adds the resumes store. Jobs and settings from version 1 are kept as they are.
const dbPromise = openDB('job-tracker', 2, {
  upgrade(db, oldVersion) {
    if (oldVersion < 1) {
      db.createObjectStore('jobs', { keyPath: 'id' })
      db.createObjectStore('settings')
    }
    if (oldVersion < 2) db.createObjectStore('resumes', { keyPath: 'id' })
  },
  blocked() {
    window.alert(
      'Job Tracker is open in another tab with an older version. Close or refresh that tab to continue.',
    )
  },
})

export async function getAllJobs() {
  return (await dbPromise).getAll('jobs')
}

export async function putJob(job) {
  await (await dbPromise).put('jobs', job)
}

// Adds several jobs in one transaction (Telegram leads).
export async function putJobs(jobs) {
  const tx = (await dbPromise).transaction('jobs', 'readwrite')
  jobs.forEach(job => tx.store.put(job))
  await tx.done
}

export async function getJob(id) {
  return (await dbPromise).get('jobs', id)
}

// Reads and changes a job in one transaction. A job that was deleted stays deleted.
export async function updateJob(id, change) {
  const tx = (await dbPromise).transaction('jobs', 'readwrite')
  const job = await tx.store.get(id)
  const next = job && change(job)
  if (next) await tx.store.put(next)
  await tx.done
  return next
}

export async function removeJob(id) {
  await (await dbPromise).delete('jobs', id)
}

export async function getAllResumes() {
  return (await dbPromise).getAll('resumes')
}

export async function putResume(resume) {
  await (await dbPromise).put('resumes', resume)
}

export async function removeResume(id) {
  await (await dbPromise).delete('resumes', id)
}

export async function getAllSettings() {
  const db = await dbPromise
  const [keys, values] = await Promise.all([db.getAllKeys('settings'), db.getAll('settings')])
  return Object.fromEntries(keys.map((key, i) => [key, values[i]]))
}

export async function getSetting(key) {
  return (await dbPromise).get('settings', key)
}

export async function updateSetting(key, change) {
  const tx = (await dbPromise).transaction('settings', 'readwrite')
  const next = change(await tx.store.get(key))
  await tx.store.put(next, key)
  await tx.done
  return next
}

export async function setSetting(key, value) {
  await (await dbPromise).put('settings', value, key)
}

// Replaces all jobs (and resumes, when given) in one transaction. Used by Import.
export async function replaceAll(jobs, resumes) {
  const db = await dbPromise
  const tx = db.transaction(resumes ? ['jobs', 'resumes'] : ['jobs'], 'readwrite')
  const jobStore = tx.objectStore('jobs')
  jobStore.clear()
  jobs.forEach(job => jobStore.put(job))
  if (resumes) {
    const resumeStore = tx.objectStore('resumes')
    resumeStore.clear()
    resumes.forEach(resume => resumeStore.put(resume))
  }
  await tx.done
}
