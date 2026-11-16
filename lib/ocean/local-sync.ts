import { ApiError, type OceanApi } from "./api"
import {
  base64Bytes,
  canEdit,
  createDirectory,
  fileBytes,
  fileRevision,
  listDirectory,
  readFile,
  sharedRoot,
  writeFile,
  type Project,
  type FileManifest
} from "./projects"
import { projectFeed, type FeedState } from "./file-feed"
import {
  fileSource,
  frontendBusy,
  onFileChange,
  publishFile,
  type FileChange
} from "./file-changes"

export type LocalDirectory = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>
}
export type SyncRecord = {
  directory: LocalDirectory
  files: Record<string, string>
  directories: string[]
  marker?: string
  enabled: boolean
  serverVersions?: Record<string, string>
  localVersions?: Record<string, string>
  cursor?: number
}
export type SyncStatus = {
  folder: string
  working: boolean
  enabled: boolean
  error?: string
  marker?: string
  phase?: string
  path?: string
  completed?: number
  total?: number
  lastSuccess?: number
  permissionRequired?: boolean
}
const markerPattern =
  /^(?:Saved \d{2}꞉\d{2} │ \d{4}\.\d{2}\.\d{2}(?: \(Ocean\d*\))?\.txt|1 saved at [^/\\\x00-\x1f]+ │ [^/\\\x00-\x1f]+)$/u
function filenameDatePart(value: string) {
  const replacements: Record<string, string> = {
    ":": "꞉",
    "/": "∕",
    "\\": "＼",
    "|": "│",
    "<": "＜",
    ">": "＞",
    '"': "＂",
    "?": "？",
    "*": "＊"
  }
  return value
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, char => replacements[char] ?? "")
    .replace(/[\u061c\u200e\u200f]/g, "")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[. ]+$/u, "")
}
export function markerName(date = new Date()) {
  const time = filenameDatePart(
    new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(date)
  )
  const day = filenameDatePart(
    new Intl.DateTimeFormat(undefined, { dateStyle: "short" }).format(date)
  )
  return `1 saved at ${time} │ ${day}`
}
export function safeParts(path: string) {
  const parts = path.split("/")
  if (
    parts.some(
      p =>
        !p ||
        p === "." ||
        p === ".." ||
        /[\\\x00-\x1f]/.test(p) ||
        p === ".agents" ||
        p === ".zfs" ||
        p.startsWith(".ocean-tmp-")
    )
  )
    throw new Error("Недопустимый путь синхронизации: " + path)
  return parts
}
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ocean-local-sync", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("folders")
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function loadSync(key: string) {
  const db = await database()
  try {
    return await new Promise<SyncRecord | undefined>((resolve, reject) => {
      const request = db.transaction("folders").objectStore("folders").get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}
export async function storeSync(key: string, record: SyncRecord) {
  const db = await database()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("folders", "readwrite")
      transaction.objectStore("folders").put(record, key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}
async function hash(file: Blob) {
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return Array.from(new Uint8Array(bytes), b =>
    b.toString(16).padStart(2, "0")
  ).join("")
}
const parent = (path: string) => path.split("/").slice(0, -1).join("/")
export class LocalSync {
  private stopped = false
  private scanning = false
  private scanDone: Promise<void> = Promise.resolve()
  private completeScan?: () => void
  private queue: Promise<unknown> = Promise.resolve()
  private markerTimer?: ReturnType<typeof setTimeout>
  private timer?: ReturnType<typeof setInterval>
  private unsubscribe?: () => void
  private unsubscribeFeed?: () => void
  private feed: FeedState = {}
  private feedReady = Promise.resolve()
  private releaseFeed?: () => void
  private progress: Partial<SyncStatus> = {}
  private lastSuccess?: number
  private abort = new AbortController()
  private localVersion(file: File) {
    return `${file.size}:${file.lastModified}`
  }
  private setVersion(
    kind: "serverVersions" | "localVersions",
    path: string,
    value: string
  ) {
    const versions = (this.record[kind] ??= {})
    Object.defineProperty(versions, path, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    })
  }
  private version(kind: "serverVersions" | "localVersions", path: string) {
    const versions = this.record[kind]
    return versions && Object.hasOwn(versions, path)
      ? versions[path]
      : undefined
  }
  private changed = false
  private serial = 0
  private versions = new Map<string, number>()
  private remotePaths = new Set<string>()
  private lastError?: unknown
  private uploads = new Map<
    string,
    { content: string; revision: string | null }
  >()
  private base(path: string) {
    return Object.hasOwn(this.record.files, path)
      ? this.record.files[path]
      : undefined
  }
  private setBase(path: string, revision: string) {
    Object.defineProperty(this.record.files, path, {
      value: revision,
      writable: true,
      enumerable: true,
      configurable: true
    })
  }
  private root: string
  constructor(
    private api: OceanApi,
    private project: Project,
    readonly record: SyncRecord,
    private persist: () => Promise<void>,
    private status: (state: SyncStatus) => void
  ) {
    this.root = sharedRoot(project)
  }
  private report(error?: unknown) {
    if (error) this.lastError = error
    if (!this.stopped)
      this.status({
        ...this.progress,
        lastSuccess: this.lastSuccess,
        folder: this.record.directory.name,
        working: this.scanning,
        enabled: true,
        marker: this.record.marker,
        error:
          this.lastError instanceof Error
            ? this.lastError.message
            : this.lastError
              ? String(this.lastError)
              : undefined
      })
  }
  private relative(path: string) {
    if (this.root && !path.startsWith(this.root + "/"))
      throw new Error("Файл вне выбранной области")
    return this.root ? path.slice(this.root.length + 1) : path
  }
  private remote(path: string) {
    return this.root ? this.root + "/" + path : path
  }
  private async directory(path: string, create: boolean) {
    let directory = this.record.directory as FileSystemDirectoryHandle
    if (path)
      for (const part of safeParts(path))
        try {
          directory = await directory.getDirectoryHandle(part, { create })
        } catch (error) {
          if (
            !create ||
            !(
              error instanceof DOMException &&
              error.name === "TypeMismatchError"
            )
          )
            throw error
          await directory.removeEntry(part)
          directory = await directory.getDirectoryHandle(part, { create: true })
          this.scheduleMarker()
        }
    return directory
  }
  private async localFile(path: string) {
    safeParts(path)
    try {
      const dir = await this.directory(parent(path), false)
      return await (await dir.getFileHandle(path.split("/").at(-1)!)).getFile()
    } catch (error) {
      if (
        error instanceof DOMException &&
        ["NotFoundError", "TypeMismatchError"].includes(error.name)
      )
        return undefined
      throw error
    }
  }
  private enqueue(action: () => Promise<void>) {
    const result = this.queue
      .catch(() => {})
      .then(async () => {
        if (!this.stopped) await action()
      })
    this.queue = result
    return result
  }
  private scheduleMarker() {
    if (this.stopped) return
    this.changed = true
    clearTimeout(this.markerTimer)
    this.markerTimer = setTimeout(() => {
      void this.enqueue(async () => {
        if (!this.changed) return
        const base = markerName()
        let name = base,
          suffix = 0
        while (this.remotePaths.has(name)) name = `${base} (Ocean${++suffix})`
        const handle = await this.record.directory.getFileHandle(name, {
          create: true
        })
        const writer = await handle.createWritable()
        await writer.close() // An intentionally empty text document.
        const previous = this.record.marker
        if (previous && previous !== name && !this.remotePaths.has(previous)) {
          const old = await this.localFile(previous)
          if (old?.size === 0) await this.record.directory.removeEntry(previous)
        }
        this.record.marker = name
        await this.persist()
        this.changed = false
        this.report()
      }).catch(error => this.report(error))
    }, 200)
  }
  private async copy(file: FileChange) {
    const path = this.relative(file.path)
    const dir = await this.directory(parent(path), true)
    const name = safeParts(path).at(-1)!
    let handle: FileSystemFileHandle
    try {
      handle = await dir.getFileHandle(name, { create: true })
    } catch (error) {
      if (
        !(error instanceof DOMException && error.name === "TypeMismatchError")
      )
        throw error
      await dir.removeEntry(name, { recursive: true })
      handle = await dir.getFileHandle(name, { create: true })
    }
    const writer = await handle.createWritable()
    try {
      await writer.write(fileBytes(file.content))
      await writer.close()
    } catch (error) {
      await writer.abort().catch(() => {})
      throw error
    }
    this.setBase(path, file.revision)
    const copied = await handle.getFile()
    if ((await hash(copied)) === file.revision)
      this.setVersion("localVersions", path, this.localVersion(copied))
    await this.persist()
    this.scheduleMarker()
  }
  accept(file: FileChange, verify = true) {
    if (this.stopped || file.project !== this.project.id)
      return Promise.resolve()
    if (this.root && !file.path.startsWith(this.root + "/"))
      return Promise.resolve()
    const path = this.relative(file.path),
      version = ++this.serial
    this.versions.set(path, version)
    return this.enqueue(async () => {
      if (this.versions.get(path) !== version) return
      // A save acknowledgement may arrive after the agent has already changed it again.
      const meta = verify
        ? await fileRevision(
            this.api,
            this.project.id,
            file.path,
            this.abort.signal
          )
        : { revision: file.revision }
      if (this.stopped || this.versions.get(path) !== version) return
      const current =
        meta.revision === file.revision
          ? file
          : {
              ...(await readFile(
                this.api,
                this.project.id,
                file.path,
                this.abort.signal
              )),
              project: this.project.id,
              path: file.path,
              source: "server" as const
            }
      const local = await this.localFile(path)
      if (
        current.source !== "server" &&
        local &&
        this.base(path) === current.revision
      ) {
        publishFile(this.api, current)
        return // A repeated own save cannot overwrite local keystrokes made after its ACK.
      }
      if (
        this.base(path) !== current.revision ||
        !local ||
        local.size > 16 * 1024 * 1024 ||
        (await hash(local)) !== current.revision
      )
        await this.copy(current)
      publishFile(this.api, current)
    })
  }
  private async serverTree(
    path: string,
    files: string[],
    directories: Set<string>
  ) {
    const children = await listDirectory(this.api, this.project.id, path)
    for (const child of children) {
      if (this.stopped) return
      if (child.kind === "file") files.push(child.path)
      else {
        directories.add(this.relative(child.path))
        await this.serverTree(child.path, files, directories)
      }
    }
  }
  private async removeLocal(path: string) {
    safeParts(path)
    try {
      const directory = await this.directory(parent(path), false)
      await directory.removeEntry(path.split("/").at(-1)!, { recursive: true })
      this.scheduleMarker()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError"))
        throw error
    }
  }
  private async localTree(
    directory: LocalDirectory,
    prefix: string,
    files: string[],
    directories: string[]
  ) {
    for await (const [name, handle] of directory.entries()) {
      if (this.stopped) return
      if (
        name === this.record.marker ||
        markerPattern.test(name) ||
        name === ".agents" ||
        name === ".zfs" ||
        name === ".DS_Store" ||
        name === "Thumbs.db" ||
        name === "desktop.ini" ||
        name.startsWith("~$") ||
        name.startsWith(".ocean-tmp-")
      )
        continue
      const path = prefix ? prefix + "/" + name : name
      safeParts(path)
      if (handle.kind === "file") files.push(path)
      else {
        directories.push(path)
        await this.localTree(
          (await directory.getDirectoryHandle(name)) as LocalDirectory,
          path,
          files,
          directories
        )
      }
    }
  }
  async scan() {
    if (this.stopped || this.scanning) return
    this.scanning = true
    this.scanDone = new Promise(resolve => {
      this.completeScan = resolve
    })
    this.report()
    try {
      this.progress = { phase: "Получаем изменения сервера…" }
      this.report()
      await this.feedReady
      if (this.stopped) return
      if (this.feed.error && !this.feed.unavailable) throw this.feed.error
      const snapshot: FileManifest | undefined = this.feed.snapshot
      const paths: string[] = [],
        directories = new Set<string>()
      const versions = new Map<string, string>()
      if (snapshot) {
        for (const entry of snapshot.entries) {
          if (this.root && !entry.path.startsWith(this.root + "/")) continue
          if (!entry.path) continue
          const path = this.relative(entry.path)
          if (entry.kind === "file") {
            paths.push(entry.path)
            versions.set(path, entry.version)
          } else directories.add(path)
        }
      } else await this.serverTree(this.root, paths, directories) // Rolling upgrade compatibility.
      if (this.stopped) return
      this.remotePaths = new Set(paths.map(path => this.relative(path)))
      // Only previously mirrored paths may be removed. A local deletion never
      // calls the Ocean delete API: existing server files are downloaded again.
      const deleted = this.record.directories.filter(
        path => !directories.has(path)
      )
      const removedFiles = Object.keys(this.record.files).filter(
        path => !this.remotePaths.has(path)
      )
      for (const path of [
        ...removedFiles,
        ...deleted.sort((a, b) => b.length - a.length)
      ]) {
        if (this.stopped) return
        if (this.remotePaths.has(path) || directories.has(path)) continue
        await this.removeLocal(path)
      }
      for (const path of directories) {
        if (this.stopped) return
        await this.directory(path, true)
        if (!this.record.directories.includes(path)) {
          this.record.directories.push(path)
          this.scheduleMarker()
        }
      }
      this.progress = {
        phase: "Сверяем файлы…",
        total: paths.length,
        completed: 0
      }
      let index = 0,
        completed = 0
      const checkFile = async (full: string) => {
        if (this.stopped) return
        const path = this.relative(full),
          ticket = this.versions.get(path)
        this.progress = { ...this.progress, path }
        this.report()
        const meta = snapshot
          ? undefined
          : await fileRevision(
              this.api,
              this.project.id,
              full,
              this.abort.signal
            )
        const local = await this.localFile(path)
        if (this.stopped || ticket !== this.versions.get(path)) return
        const baseline = this.base(path)
        const serverChanged = snapshot
          ? versions.get(path) !== this.version("serverVersions", path)
          : meta!.revision !== baseline
        let applied = false
        if (serverChanged || !local || !baseline) {
          const file = await readFile(
            this.api,
            this.project.id,
            full,
            this.abort.signal
          )
          if (ticket !== this.versions.get(path)) return
          // A metadata event for our already acknowledged bytes is not a new
          // server version. Local edits made after that save may upload normally.
          if (file.revision !== baseline || !local) {
            await this.accept(
              {
                project: this.project.id,
                path: full,
                ...file,
                source: fileSource(
                  this.api,
                  this.project.id,
                  full,
                  file.revision
                )
              },
              false
            )
            applied = true
          }
        }
        if (!applied && local && baseline) {
          if (local.size > 16 * 1024 * 1024)
            throw new Error("Файл больше 16 МБ: " + path)
          if (
            this.version("localVersions", path) !== this.localVersion(local)
          ) {
            if ((await hash(local)) !== baseline) {
              if (frontendBusy(this.api, this.project.id, full)) return
              if (canEdit(this.project, full))
                await this.upload(path, local, baseline)
              else
                await this.accept(
                  {
                    project: this.project.id,
                    path: full,
                    ...(await readFile(
                      this.api,
                      this.project.id,
                      full,
                      this.abort.signal
                    )),
                    source: "server"
                  },
                  false
                )
            } else
              this.setVersion("localVersions", path, this.localVersion(local))
          }
        }
        if (versions.has(path))
          this.setVersion("serverVersions", path, versions.get(path)!)
        this.progress = { ...this.progress, completed: ++completed }
        this.report()
      }
      // Bound parallel reads, but await every worker even if one fails: pause
      // and resume cannot overlap an old scan still writing to disk.
      const workers = await Promise.allSettled(
        Array.from({ length: Math.min(4, paths.length) }, async () => {
          while (index < paths.length && !this.stopped)
            await checkFile(paths[index++])
        })
      )
      const failed = workers.find(result => result.status === "rejected")
      if (failed?.status === "rejected") throw failed.reason
      if (this.stopped) return
      this.progress = { phase: "Проверяем папку компьютера…" }
      this.report()
      const localFiles: string[] = [],
        localDirectories: string[] = []
      await this.localTree(
        this.record.directory,
        "",
        localFiles,
        localDirectories
      )
      for (const path of localDirectories) {
        if (this.stopped) return
        if (
          directories.has(path) ||
          this.record.directories.includes(path) ||
          deleted.some(p => path.startsWith(p + "/"))
        )
          continue
        const full = this.remote(path)
        if (
          canEdit(this.project, full, true) &&
          canEdit(this.project, parent(full), true)
        ) {
          await createDirectory(this.api, this.project.id, full)
          directories.add(path)
          this.record.directories.push(path)
        }
      }
      for (const path of localFiles) {
        if (this.stopped) return
        if (
          this.remotePaths.has(path) ||
          this.base(path) ||
          deleted.some(p => path.startsWith(p + "/"))
        )
          continue
        const full = this.remote(path)
        if (
          canEdit(this.project, full) &&
          canEdit(this.project, parent(full), true) &&
          !frontendBusy(this.api, this.project.id, full)
        ) {
          const local = await this.localFile(path)
          if (local) await this.upload(path, local, null)
        }
      }
      if (snapshot) this.record.cursor = snapshot.cursor
      await this.persist()
      this.lastSuccess = Date.now()
      if (!this.record.marker) this.scheduleMarker()
    } catch (error) {
      this.scanning = false
      this.report(error)
      return
    } finally {
      this.scanning = false
      this.completeScan?.()
      this.completeScan = undefined
    }
    this.lastError = undefined
    this.progress = {}
    this.report()
  }
  private async upload(path: string, local: File, revision: string | null) {
    const full = this.remote(path)
    if (local.size > 16 * 1024 * 1024)
      throw new Error("Файл больше 16 МБ: " + path)
    const content = await local.arrayBuffer()
    if (content.byteLength > 16 * 1024 * 1024)
      throw new Error("Файл больше 16 МБ: " + path)
    if (frontendBusy(this.api, this.project.id, full) || this.stopped) return
    const snapshot = this.uploads.get(path) ?? {
      content: base64Bytes(new Uint8Array(content)),
      revision
    }
    this.uploads.set(path, snapshot)
    try {
      const result = await writeFile(
        this.api,
        this.project.id,
        full,
        snapshot.content,
        snapshot.revision,
        "folder"
      )
      this.uploads.delete(path)
      this.setBase(path, result.revision)
      await this.persist()
      const latest = await this.localFile(path)
      if (
        latest &&
        latest.size <= 16 * 1024 * 1024 &&
        (await hash(latest)) === result.revision
      ) {
        this.setVersion("localVersions", path, this.localVersion(latest))
        await this.persist()
        this.scheduleMarker()
      }
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.problem.code !== "RecoveryRequired"
      )
        this.uploads.delete(path)
      if (
        error instanceof ApiError &&
        error.problem.code === "RevisionConflict"
      )
        await this.accept({
          project: this.project.id,
          path: full,
          ...(await readFile(this.api, this.project.id, full)),
          source: "server"
        })
      else throw error
    }
  }
  start() {
    let ready!: () => void
    this.feedReady = new Promise(resolve => {
      ready = resolve
      this.releaseFeed = resolve
    })
    this.unsubscribeFeed = projectFeed(this.api, this.project.id).subscribe(
      state => {
        const changed = state.snapshot?.cursor !== this.feed.snapshot?.cursor
        this.feed = state
        if (state.snapshot || state.error) ready()
        if (changed) void this.scan()
      }
    )
    this.unsubscribe = onFileChange(this.api, file => {
      if (
        file.project === this.project.id &&
        (!this.root || file.path.startsWith(this.root + "/")) &&
        this.base(this.relative(file.path)) !== file.revision
      )
        void this.accept(file).catch(error => this.report(error))
    })
    this.timer = setInterval(() => void this.scan(), 3000)
    void this.scan()
  }
  async stop() {
    this.stopped = true
    clearInterval(this.timer)
    clearTimeout(this.markerTimer)
    this.unsubscribe?.()
    this.unsubscribeFeed?.()
    this.releaseFeed?.()
    this.abort.abort()
    await this.scanDone
    await this.queue.catch(() => {})
  }
}
