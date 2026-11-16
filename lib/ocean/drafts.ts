const prefix = "ocean.file-draft:"
export type FileDraft = { revision: string; text: string }
export const draftKey = (user: string, project: string, path: string) =>
  prefix + JSON.stringify([user, project, path])

export function loadDraft(key: string): FileDraft | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null")
    if (
      value &&
      /^[a-f0-9]{64}$/.test(value.revision) &&
      typeof value.text === "string"
    )
      return value
  } catch {
    /* The editor still works when browser storage is unavailable. */
  }
}

export function storeDraft(key: string, value?: FileDraft) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export function clearUserDrafts(user: string) {
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(prefix)) continue
    try {
      if (JSON.parse(key.slice(prefix.length))[0] === user)
        sessionStorage.removeItem(key)
    } catch {
      /* Ignore unrelated malformed entries. */
    }
  }
}
