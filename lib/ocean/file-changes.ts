import type { OceanApi } from "./api"

export type FileChange = {
  project: string
  path: string
  content: string
  revision: string
  source: "server" | "frontend" | "folder"
}
type Channel = {
  listeners: Set<(file: FileChange) => void>
  latest: Map<string, FileChange>
  editors: Map<string, () => boolean>
}
const channels = new WeakMap<OceanApi, Channel>()
const key = (project: string, path: string) => JSON.stringify([project, path])
function channel(api: OceanApi) {
  let value = channels.get(api)
  if (!value) {
    value = { listeners: new Set(), latest: new Map(), editors: new Map() }
    channels.set(api, value)
  }
  return value
}
export function publishFile(api: OceanApi, file: FileChange) {
  const state = channel(api)
  const previous = state.latest.get(key(file.project, file.path))
  // A read of our own acknowledged write retains its origin, rather than
  // discarding newer keystrokes as if it were an external server update.
  const next =
    file.source === "server" && previous?.revision === file.revision
      ? { ...file, source: previous.source }
      : file
  state.latest.set(key(file.project, file.path), next)
  for (const listener of state.listeners) {
    try {
      listener(next)
    } catch {
      /* A UI/disk callback cannot invalidate an acknowledged server write. */
    }
  }
}
export function fileSource(
  api: OceanApi,
  project: string,
  path: string,
  revision: string
) {
  const file = channel(api).latest.get(key(project, path))
  return file?.revision === revision ? file.source : "server"
}
export function onFileChange(
  api: OceanApi,
  listener: (file: FileChange) => void
) {
  channel(api).listeners.add(listener)
  return () => {
    channel(api).listeners.delete(listener)
  }
}
export function registerEditor(
  api: OceanApi,
  project: string,
  path: string,
  busy: () => boolean
) {
  const editors = channel(api).editors
  const id = key(project, path)
  editors.set(id, busy)
  return () => {
    if (editors.get(id) === busy) editors.delete(id)
  }
}
export function frontendBusy(api: OceanApi, project: string, path: string) {
  return channel(api).editors.get(key(project, path))?.() ?? false
}
