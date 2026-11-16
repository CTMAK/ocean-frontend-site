import { ApiError, type OceanApi } from "./api"
import {
  fileChanges,
  fileManifest,
  type FileManifest,
  type ManifestEntry
} from "./projects"

export type FeedState = {
  snapshot?: FileManifest
  error?: unknown
  unavailable?: boolean
}
type Listener = (state: FeedState) => void
const feeds = new WeakMap<OceanApi, Map<string, FileFeed>>()
const inside = (path: string, root: string) =>
  path === root || path.startsWith(root + "/")

// One metadata manifest and one cursor poll per open project, shared by the tree,
// editor and local copy. Only changed bytes are downloaded by each consumer.
export class FileFeed {
  state: FeedState = {}
  private listeners = new Set<Listener>()
  private controller = new AbortController()
  private timer?: ReturnType<typeof setTimeout>
  private running = false
  constructor(
    private api: OceanApi,
    private project: string,
    private dispose: () => void
  ) {}
  subscribe(listener: Listener) {
    this.listeners.add(listener)
    listener(this.state)
    if (!this.running) void this.poll()
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) {
        clearTimeout(this.timer)
        this.controller.abort()
        this.dispose()
      }
    }
  }
  private async poll() {
    if (this.running || this.controller.signal.aborted) return
    this.running = true
    let snapshot = this.state.snapshot
    let more = false
    try {
      if (!snapshot)
        snapshot = await fileManifest(
          this.api,
          this.project,
          this.controller.signal
        )
      else {
        const page = await fileChanges(
          this.api,
          this.project,
          snapshot.cursor,
          this.controller.signal
        )
        if (page.reset || page.changes.some(event => event.action === "reset"))
          snapshot = await fileManifest(
            this.api,
            this.project,
            this.controller.signal
          )
        else if (page.cursor !== snapshot.cursor) {
          const entries = new Map(
            snapshot.entries.map(entry => [entry.path, entry])
          )
          for (const event of page.changes) {
            const path = event.path
            if (!path) continue
            if (event.action === "remove" || event.action === "rename") {
              for (const [name, entry] of Array.from(entries)) {
                if (!inside(name, path)) continue
                entries.delete(name)
                if (event.action === "rename" && event.target) {
                  const target = event.target + name.slice(path.length)
                  entries.set(target, { ...entry, path: target })
                }
              }
            } else {
              const old = entries.get(path)
              entries.set(path, {
                path,
                kind:
                  event.action === "mkdir"
                    ? "directory"
                    : (old?.kind ?? "file"),
                size: event.size ?? old?.size ?? 0,
                version: event.version ?? "event:" + event.seq
              })
            }
          }
          snapshot = {
            cursor: page.cursor,
            entries: Array.from(entries.values())
          }
          // An incoming rename whose source was outside ACL visibility is sent as reset by Backend.
        }
        more = page.has_more
      }
      this.state = { snapshot }
    } catch (error) {
      this.state = {
        snapshot,
        error,
        unavailable:
          error instanceof ApiError &&
          ["FileChangesUnavailable", "NotFound"].includes(
            error.problem.code ?? ""
          )
      }
    } finally {
      this.running = false
    }
    if (this.controller.signal.aborted) return
    for (const listener of this.listeners) {
      try {
        listener(this.state)
      } catch {
        /* Consumer errors cannot stop the shared feed. */
      }
    }
    clearTimeout(this.timer)
    this.timer = setTimeout(
      () => void this.poll(),
      more ? 0 : this.state.unavailable ? 15000 : 2000
    )
  }
}
export function projectFeed(api: OceanApi, id: string) {
  let projects = feeds.get(api)
  if (!projects) {
    projects = new Map()
    feeds.set(api, projects)
  }
  let feed = projects.get(id)
  if (!feed) {
    feed = new FileFeed(api, id, () => projects!.delete(id))
    projects.set(id, feed)
  }
  return feed
}

export function manifestChildren(entries: ManifestEntry[], directory: string) {
  const prefix = directory ? directory + "/" : ""
  return entries
    .filter(
      entry =>
        entry.path.startsWith(prefix) &&
        !entry.path.slice(prefix.length).includes("/")
    )
    .map(entry => ({
      path: entry.path,
      name: entry.path.slice(prefix.length),
      kind: entry.kind
    }))
    .sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)
    )
}
