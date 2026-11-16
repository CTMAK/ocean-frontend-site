"use client"

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { AgentPanel } from "@/components/chat/agent-panel"
import { FolderSessions } from "@/components/chat/folder-sessions"
import { useProjectSessions } from "@/components/chat/use-project-sessions"
import { type Session } from "@/lib/ocean/sessions"
import { OceanShell } from "@/components/brand/ocean-shell"
import { officeType } from "@/lib/ocean/office"
const OfficeEditor = dynamic(
  () => import("./office-editor").then(module => module.OfficeEditor),
  { ssr: false }
)
import {
  ChevronDown,
  ChevronRight,
  Download,
  File,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Maximize2,
  Minimize2,
  Menu,
  MoreHorizontal,
  RefreshCw,
  Save,
  Search,
  Upload
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { ApiError, errorMessage, type OceanApi } from "@/lib/ocean/api"
import {
  base64Text,
  base64Bytes,
  createDirectory,
  canEdit,
  sharedRoot,
  deleteEntry,
  fileBytes,
  fileRevision,
  listDirectory,
  readFile,
  renameEntry,
  writeFile,
  type Entry,
  type Project
} from "@/lib/ocean/projects"
import { ActionDialog, type Action } from "./action-dialog"
import { FileSearch } from "./file-search"
import { ShareProject } from "./share-project"
import { draftKey, loadDraft, storeDraft } from "@/lib/ocean/drafts"
import { useTreeUpload } from "./use-tree-upload"
import {
  projectFeed,
  manifestChildren,
  type FeedState
} from "@/lib/ocean/file-feed"
import { LocalSyncControl } from "./local-sync-control"
import {
  fileSource,
  onFileChange,
  publishFile,
  registerEditor,
  type FileChange
} from "@/lib/ocean/file-changes"

type Document = {
  path: string
  revision: string
  content: string
  text: string | null
  crlf: boolean
}
type FolderState = { entries?: Entry[]; error?: string }

const filename = (path: string) => path.split("/").at(-1) || ""
const parentOf = (path: string) => path.split("/").slice(0, -1).join("/")

function childPath(directory: string, name: string) {
  if (!name || /[\/\\\x00-\x1f]/.test(name) || name === "." || name === "..") {
    throw new Error("Введите имя без разделителей пути.")
  }
  return directory ? directory + "/" + name : name
}

function decode(content: string) {
  try {
    const value = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true
    }).decode(fileBytes(content))
    return value.includes("\0") ? null : value
  } catch {
    return null
  }
}

function download(document: Pick<Document, "content" | "path">) {
  const url = URL.createObjectURL(new Blob([fileBytes(document.content)]))
  const link = window.document.createElement("a")
  link.href = url
  link.download = filename(document.path)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ProjectFiles({
  api,
  userId,
  project,
  readOnly,
  navigation,
  headerActions,
  chatAllowed,
  sidebar,
  setSidebar,
  chat,
  setChat,
  onDirty,
  onBusy
}: {
  api: OceanApi
  userId: string
  project: Project
  readOnly: boolean
  navigation: ReactNode
  headerActions: ReactNode
  chatAllowed: boolean
  sidebar: boolean
  setSidebar: (visible: boolean) => void
  chat: boolean
  setChat: (visible: boolean) => void
  onDirty: (dirty: boolean) => void
  onBusy: (busy: boolean) => void
}) {
  const id = project.id
  const root = sharedRoot(project)
  const feed = useRef<FeedState>({})
  const checkedVersion = useRef<string>(undefined)
  useEffect(
    () =>
      projectFeed(api, id).subscribe(state => {
        feed.current = state
      }),
    [api, id]
  )
  const projectSessions = useProjectSessions(api, id, chatAllowed)
  const [sessionRequest, setSessionRequest] = useState<{ session: Session }>()
  const [folders, setFolders] = useState<Record<string, FolderState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [directory, setDirectory] = useState(root)
  const [path, setPath] = useState("")
  const [file, setFile] = useState<Document>()
  const [text, setText] = useState("")
  const [fileError, setFileError] = useState("")
  const [draftNotice, setDraftNotice] = useState("")
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [automaticSaving, setAutomaticSaving] = useState(false)
  const textPending = useRef<{
    path: string
    content: string
    revision: string
    text: string
  }>(undefined)
  const saveAction = useRef<(automatic?: boolean) => Promise<void>>(
    async () => {}
  )
  const retryAfter = useRef(0)
  const [full, setFull] = useState(false)
  const [search, setSearch] = useState(false)
  const [officeDirty, setOfficeDirty] = useState(false)
  const [officeVersion, setOfficeVersion] = useState(0)
  const [agentHost, setAgentHost] = useState<HTMLDivElement | null>(null)
  const [action, setAction] = useState<Action>()
  const [sharing, setSharing] = useState<Entry>()
  const [uploadError, setUploadError] = useState("")
  const [uploadStatus, setUploadStatus] = useState("")
  const [downloading, setDownloading] = useState("")
  const [downloadError, setDownloadError] = useState("")
  const downloadBusy = useRef(false)
  const uploadBusy = useRef(false)
  const uploadInput = useRef<HTMLInputElement>(null)
  const folderReads = useRef(new Map<string, AbortController>())
  const folderCache = useRef<Record<string, FolderState>>({})
  const typeCheckedAt = useRef(new Map<string, number>())
  useEffect(() => {
    folderCache.current = folders
  }, [folders])
  const fileRead = useRef<AbortController>(null)
  const dirty = officeDirty || (file?.text != null && text !== file.text)
  const office = file && officeType(file.path) ? file : undefined
  const showChat = chatAllowed && chat && !full
  const directoryReadOnly = readOnly || !canEdit(project, directory, true)
  const fileReadOnly = readOnly || !canEdit(project, path)
  const editorState = useRef({ dirty, saving, file, text, fileReadOnly })
  useEffect(() => {
    editorState.current = { dirty, saving, file, text, fileReadOnly }
  }, [dirty, saving, file, text, fileReadOnly])

  const applyObserved = useCallback(
    (change: FileChange) => {
      const current = editorState.current
      if (
        change.project !== id ||
        current.file?.path !== change.path ||
        current.file.revision === change.revision ||
        current.saving ||
        textPending.current ||
        change.source === "frontend"
      )
        return
      const original = officeType(change.path) ? null : decode(change.content)
      const next: Document = {
        ...change,
        text: original?.replaceAll("\r\n", "\n") ?? null,
        crlf: original?.includes("\r\n") ?? false
      }
      if (change.source === "folder" && current.dirty) {
        // The editor has priority over a local-folder upload that was already in flight.
        editorState.current.file = next
        setFile(next)
        return
      }
      const replaced = current.dirty
      editorState.current = {
        ...current,
        file: next,
        text: next.text ?? "",
        dirty: false
      }
      storeDraft(draftKey(userId, id, change.path))
      setFile(next)
      setText(next.text ?? "")
      setOfficeDirty(false)
      setOfficeVersion(value => value + 1)
      setFileError("")
      setDraftNotice(
        replaced
          ? "Получена серверная версия. Несохранённые правки заменены."
          : ""
      )
      setSaved(false)
      onDirty(false)
    },
    [id, userId, onDirty]
  )

  useEffect(() => onFileChange(api, applyObserved), [api, applyObserved])
  useEffect(() => {
    if (!path) return
    return registerEditor(
      api,
      id,
      path,
      () => editorState.current.dirty || editorState.current.saving
    )
  }, [api, id, path])

  useEffect(() => {
    if (!file || file.text === null || fileReadOnly) return
    const key = draftKey(userId, id, file.path)
    const persist = () => {
      if (
        !storeDraft(
          key,
          text !== file.text ? { revision: file.revision, text } : undefined
        )
      )
        setDraftNotice(
          "Не удалось сохранить черновик в браузере. Оставьте вкладку открытой до сохранения файла."
        )
    }
    const timer = setTimeout(persist, 250)
    window.addEventListener("pagehide", persist)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("pagehide", persist)
    }
  }, [file, text, fileReadOnly, userId, id])

  useEffect(() => {
    if (!file) return
    const controller = new AbortController()
    let pending = false
    async function check() {
      if (
        pending ||
        document.hidden ||
        editorState.current.saving ||
        textPending.current
      )
        return
      pending = true
      try {
        const manifest = feed.current.snapshot
        const entry = manifest?.entries.find(entry => entry.path === file!.path)
        if (manifest && (!entry || entry.kind !== "file")) {
          if (
            editorState.current.file?.path === file!.path &&
            !editorState.current.saving
          ) {
            storeDraft(draftKey(userId, id, file!.path))
            editorState.current = {
              ...editorState.current,
              file: undefined,
              text: "",
              dirty: false
            }
            setFile(undefined)
            setText("")
            setOfficeDirty(false)
            onDirty(false)
            setDraftNotice("Файл удалён из Ocean.")
          }
          return
        }
        if (
          entry &&
          checkedVersion.current === file!.path + ":" + entry.version
        )
          return
        const stat = entry
          ? { revision: null }
          : await fileRevision(api, id, file!.path, controller.signal)
        if (
          controller.signal.aborted ||
          stat.revision === editorState.current.file?.revision
        )
          return
        const remote = await readFile(api, id, file!.path, controller.signal)
        if (
          controller.signal.aborted ||
          editorState.current.saving ||
          editorState.current.file?.path !== file!.path
        )
          return
        if (entry) checkedVersion.current = file!.path + ":" + entry.version
        if (remote.revision === editorState.current.file?.revision) return
        publishFile(api, {
          project: id,
          path: file!.path,
          ...remote,
          source: "server"
        })
      } catch {
        /* Keep local edits on network errors; mutations report delivery failures. */
      } finally {
        pending = false
      }
    }
    const checkVisible = () => {
      void check()
    }
    const timer = setInterval(
      () => {
        void check()
      },
      file.content.length > 2 * 1024 * 1024 ? 5000 : 2000
    )
    document.addEventListener("visibilitychange", checkVisible)
    window.addEventListener("focus", checkVisible)
    window.addEventListener("online", checkVisible)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", checkVisible)
      window.removeEventListener("focus", checkVisible)
      window.removeEventListener("online", checkVisible)
    }
  }, [api, id, file, userId, onDirty])

  useEffect(() => {
    function openSearch(event: KeyboardEvent) {
      if (
        !full &&
        !saving &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault()
        setSearch(true)
      }
    }
    window.addEventListener("keydown", openSearch)
    return () => window.removeEventListener("keydown", openSearch)
  }, [full, saving])
  const markOfficeDirty = useCallback(
    (value: boolean) => {
      editorState.current.dirty = value
      setOfficeDirty(value)
      onDirty(value)
    },
    [onDirty]
  )

  const refresh = useCallback(
    async (folder: string, automatic = false) => {
      const reads = folderReads.current
      if (automatic && reads.has(folder)) return
      reads.get(folder)?.abort()
      const controller = new AbortController()
      reads.set(folder, controller)
      try {
        const previous = folderCache.current[folder]
        const refreshTypes =
          !automatic ||
          Date.now() - (typeCheckedAt.current.get(folder) || 0) > 10000
        const manifest = feed.current.snapshot
        const next = manifest
          ? manifestChildren(manifest.entries, folder)
          : undefined
        const entries = next
          ? previous?.entries &&
            JSON.stringify(previous.entries) === JSON.stringify(next)
            ? previous.entries
            : next
          : await listDirectory(
              api,
              id,
              folder,
              controller.signal,
              previous?.entries,
              refreshTypes
            )
        if (!controller.signal.aborted) {
          if (refreshTypes) typeCheckedAt.current.set(folder, Date.now())
          if (entries !== previous?.entries || previous?.error) {
            folderCache.current = {
              ...folderCache.current,
              [folder]: { entries }
            }
            setFolders(current => ({ ...current, [folder]: { entries } }))
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = errorMessage(error)
          if (folderCache.current[folder]?.error !== message) {
            folderCache.current = {
              ...folderCache.current,
              [folder]: { ...folderCache.current[folder], error: message }
            }
            setFolders(current => ({
              ...current,
              [folder]: { ...current[folder], error: message }
            }))
          }
          if (
            folder !== root &&
            error instanceof ApiError &&
            [404, 422].includes(error.status)
          )
            typeCheckedAt.current.delete(parentOf(folder))
        }
      } finally {
        if (reads.get(folder) === controller) reads.delete(folder)
      }
    },
    [api, id, root]
  )

  const refreshVisible = useCallback(
    (automatic = false) => {
      const visit = (folder: string) => {
        if (!folderReads.current.has(folder)) void refresh(folder, automatic)
        for (const entry of folderCache.current[folder]?.entries || []) {
          if (entry.kind === "directory" && expanded.has(entry.path))
            visit(entry.path)
        }
      }
      visit(root)
    },
    [expanded, refresh, root]
  )

  useEffect(() => {
    const check = () => {
      if (!document.hidden && sidebar && !full && !editorState.current.saving)
        refreshVisible(true)
    }
    queueMicrotask(check)
    const timer = setInterval(check, 1500)
    document.addEventListener("visibilitychange", check)
    window.addEventListener("focus", check)
    window.addEventListener("online", check)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", check)
      window.removeEventListener("focus", check)
      window.removeEventListener("online", check)
    }
  }, [refreshVisible, sidebar, full])

  useEffect(() => {
    const reads = folderReads.current
    void refresh(root)
    return () => {
      for (const controller of reads.values()) controller.abort()
      fileRead.current?.abort()
      onDirty(false)
      onBusy(false)
    }
  }, [refresh, onDirty, onBusy, root])

  useEffect(() => {
    if (!dirty) return
    const preventLose = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", preventLose)
    return () => window.removeEventListener("beforeunload", preventLose)
  }, [dirty])

  function clearEditor() {
    fileRead.current?.abort()
    setPath("")
    setFile(undefined)
    setText("")
    setFileError("")
    setDraftNotice("")
    setSaved(false)
    setOfficeDirty(false)
    setFull(false)
    onDirty(false)
  }

  function mayLeave() {
    return (
      !saving &&
      (!dirty ||
        window.confirm(
          "В файле есть несохранённые правки. Продолжить без сохранения?"
        ))
    )
  }

  function selectDirectory(folder: string, toggle = false) {
    setDirectory(folder)
    if (!folder) return
    const next = new Set(expanded)
    if (toggle && next.has(folder)) next.delete(folder)
    else {
      next.add(folder)
      if (!folders[folder]?.entries || folders[folder]?.error)
        void refresh(folder)
    }
    setExpanded(next)
  }

  function openDirectorySession(session: Session) {
    selectDirectory(session.scope)
    setSessionRequest({ session })
    setChat(true)
  }

  async function openFile(next: string) {
    fileRead.current?.abort()
    const controller = new AbortController()
    fileRead.current = controller
    setDirectory(parentOf(next))
    setPath(next)
    if (next !== path) setFull(false)
    setFile(undefined)
    setFileError("")
    setDraftNotice("")
    setSaved(false)
    setOfficeDirty(false)
    setOfficeVersion(value => value + 1)
    onDirty(false)
    if (window.matchMedia("(max-width: 700px)").matches) setSidebar(false)
    try {
      const data = await readFile(api, id, next, controller.signal)
      if (controller.signal.aborted) return
      const original = officeType(next) ? null : decode(data.content)
      const value = original?.replaceAll("\r\n", "\n") ?? null
      const candidate =
        value !== null && canEdit(project, next)
          ? loadDraft(draftKey(userId, id, next))
          : undefined
      const draft =
        candidate?.revision === data.revision && candidate.text !== value
          ? candidate
          : undefined
      if (candidate && candidate.revision !== data.revision)
        storeDraft(draftKey(userId, id, next))
      setFile({
        ...data,
        revision: draft?.revision ?? data.revision,
        path: next,
        text: value,
        crlf: original?.includes("\r\n") ?? false
      })
      setText(draft?.text ?? value ?? "")
      if (draft && draft.text !== value) {
        onDirty(true)
        setDraftNotice("Восстановлен черновик этой вкладки.")
      }
    } catch (error) {
      if (!controller.signal.aborted) setFileError(errorMessage(error))
    }
  }

  async function save(automatic = false) {
    const current = editorState.current
    if (
      current.fileReadOnly ||
      !current.file ||
      current.file.text === null ||
      !current.dirty ||
      current.saving
    )
      return
    current.saving = true
    setSaving(true)
    setAutomaticSaving(automatic)
    onBusy(true)
    setFileError("")
    const original = current.file
    try {
      if (!textPending.current) {
        const value = current.text
        textPending.current = {
          path: original.path,
          revision: original.revision,
          text: value,
          content: base64Text(
            original.crlf ? value.replaceAll("\n", "\r\n") : value
          )
        }
      }
      const snapshot = textPending.current
      const { revision } = await writeFile(
        api,
        id,
        snapshot.path,
        snapshot.content,
        snapshot.revision
      )
      textPending.current = undefined
      if (editorState.current.file?.path !== snapshot.path) return
      const next = {
        ...editorState.current.file,
        content: snapshot.content,
        revision,
        text: snapshot.text
      }
      const changed = editorState.current.text !== snapshot.text
      editorState.current.file = next
      editorState.current.dirty = changed
      setFile(next)
      storeDraft(
        draftKey(userId, id, snapshot.path),
        changed ? { revision, text: editorState.current.text } : undefined
      )
      setDraftNotice("")
      onDirty(changed)
      setSaved(!changed)
      retryAfter.current = 0
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.problem.code !== "RecoveryRequired"
      )
        textPending.current = undefined
      if (
        error instanceof ApiError &&
        error.problem.code === "RevisionConflict"
      ) {
        try {
          const remote = await readFile(api, id, original.path)
          editorState.current.saving = false
          publishFile(api, {
            project: id,
            path: original.path,
            ...remote,
            source: fileSource(api, id, original.path, remote.revision)
          })
          return
        } catch {
          /* Retry without losing the dirty editor when the server is unreachable. */
        }
      }
      retryAfter.current = Date.now() + 3000
      setFileError(errorMessage(error))
    } finally {
      editorState.current.saving = false
      setSaving(false)
      setAutomaticSaving(false)
      onBusy(false)
    }
  }

  useEffect(() => {
    saveAction.current = save
  })
  useEffect(() => {
    if (!file || file.text === null || fileReadOnly || !dirty || saving) return
    const timer = setTimeout(
      () => void saveAction.current(true),
      Math.max(500, retryAfter.current - Date.now())
    )
    return () => clearTimeout(timer)
  }, [file, text, fileReadOnly, dirty, saving])

  function add(kind: Entry["kind"]) {
    if (directoryReadOnly) return
    if (kind === "file" && !mayLeave()) return
    const parent = directory
    const folder = kind === "directory"
    setAction({
      title: folder ? "Новая папка" : "Новый файл",
      label: "Создать",
      prompt: parent || project.name,
      field: folder ? "Имя папки" : "Имя файла",
      run: async name => {
        const target = childPath(parent, name)
        if (folder) await createDirectory(api, id, target)
        else await writeFile(api, id, target, "", null)
        selectDirectory(parent)
        await refresh(parent)
        if (!folder) await openFile(target)
      }
    })
  }

  function revealUploadDirectory(folder: string) {
    const parts = folder.split("/").filter(Boolean)
    const ancestors = parts.map((_, index) =>
      parts.slice(0, index + 1).join("/")
    )
    setExpanded(current => new Set([...current, ...ancestors]))
    if (!folders[folder]?.entries && !folderReads.current.has(folder))
      void refresh(folder)
  }

  async function uploadLocalFiles(
    files: File[],
    destination: string,
    openAfter = false
  ) {
    if (
      !files.length ||
      saving ||
      editorState.current.saving ||
      uploadBusy.current
    )
      return
    if (readOnly || !canEdit(project, destination, true)) {
      setUploadError("У вас нет прав на загрузку в эту папку.")
      return
    }
    if (openAfter && files.length === 1 && !mayLeave()) return
    uploadBusy.current = true
    editorState.current.saving = true
    setUploadError("")
    setSaving(true)
    onBusy(true)
    const errors: string[] = []
    const uploaded: string[] = []
    const label = project.name + (destination ? " / " + destination : "")
    try {
      for (const [index, local] of files.entries()) {
        setUploadStatus(`Загрузка ${index + 1} из ${files.length} → ${label}`)
        try {
          if (local.size > 16 * 1024 * 1024)
            throw new Error("Максимальный размер файла — 16 МБ")
          const target = childPath(destination, local.name)
          const content = base64Bytes(new Uint8Array(await local.arrayBuffer()))
          await writeFile(api, id, target, content, null)
          uploaded.push(target)
        } catch (error) {
          const message =
            error instanceof ApiError &&
            error.problem.code === "RevisionConflict"
              ? "Файл с таким именем уже существует. Переименуйте загружаемый файл."
              : errorMessage(error)
          errors.push(local.name + ": " + message)
        }
      }
      if (uploaded.length) {
        revealUploadDirectory(destination)
        await refresh(destination)
        if (openAfter && files.length === 1) await openFile(uploaded[0])
      }
      setUploadStatus(
        `Загружено ${uploaded.length} из ${files.length} → ${label}`
      )
      setUploadError(errors.join("\n"))
    } finally {
      uploadBusy.current = false
      setSaving(false)
      onBusy(false)
    }
  }

  const treeUpload = useTreeUpload({
    root,
    canUpload: folder => !saving && !readOnly && canEdit(project, folder, true),
    expand: revealUploadDirectory,
    upload: uploadLocalFiles,
    reject: setUploadError
  })

  function editEntry(entry: Entry, remove: boolean) {
    if (
      readOnly ||
      !canEdit(project, entry.path) ||
      !canEdit(project, parentOf(entry.path), true)
    )
      return
    const affectsFile = path === entry.path || path.startsWith(entry.path + "/")
    if (affectsFile && !mayLeave()) return
    const parent = parentOf(entry.path)
    setAction({
      title: remove ? "Удалить «" + entry.name + "»?" : "Переименовать",
      label: remove ? "Удалить" : "Переименовать",
      prompt:
        remove && entry.kind === "directory"
          ? "Удалить можно пустую папку."
          : entry.path,
      field: remove ? undefined : "Новое имя",
      initial: entry.name,
      danger: remove,
      run: async value => {
        const target = remove ? "" : childPath(parent, value)
        if (!remove && target === entry.path) return
        if (remove) {
          const revision =
            entry.kind === "directory"
              ? null
              : file?.path === entry.path
                ? file.revision
                : (await readFile(api, id, entry.path)).revision
          await deleteEntry(api, id, entry.path, revision)
        } else {
          await renameEntry(api, id, entry.path, target)
        }
        if (directory === entry.path || directory.startsWith(entry.path + "/"))
          setDirectory(parent)
        if (entry.kind === "directory") {
          setExpanded(
            current =>
              new Set(
                [...current].filter(
                  item =>
                    item !== entry.path && !item.startsWith(entry.path + "/")
                )
              )
          )
          setFolders(current =>
            Object.fromEntries(
              Object.entries(current).filter(
                ([item]) =>
                  item !== entry.path && !item.startsWith(entry.path + "/")
              )
            )
          )
        }
        if (affectsFile) {
          if (remove) clearEditor()
          else await openFile(target + path.slice(entry.path.length))
        }
        await refresh(parent)
      }
    })
  }

  async function downloadEntry(entry: Entry) {
    if (downloadBusy.current) return
    downloadBusy.current = true
    setDownloading(entry.name)
    setDownloadError("")
    try {
      const data = await readFile(api, id, entry.path)
      download({ path: entry.path, content: data.content })
    } catch (error) {
      setDownloadError(entry.name + ": " + errorMessage(error))
    } finally {
      downloadBusy.current = false
      setDownloading("")
    }
  }

  function renderFolder(folder: string) {
    const data = Object.hasOwn(folders, folder) ? folders[folder] : undefined
    return (
      <>
        {data?.error && (
          <p className="ocean-tree-status ocean-error" role="alert">
            {data.error}
          </p>
        )}
        {!data && (
          <p className="ocean-tree-status" role="status">
            Загрузка…
          </p>
        )}
        {data?.entries?.length === 0 && (
          <p className="ocean-tree-status">Папка пуста</p>
        )}
        {data?.entries?.map(entry => {
          const isFolder = entry.kind === "directory"
          const isOpen = expanded.has(entry.path)
          const active = isFolder
            ? entry.path === directory
            : entry.path === path
          const Icon = isFolder ? (isOpen ? FolderOpen : Folder) : FileText
          const editable =
            !readOnly &&
            canEdit(project, entry.path) &&
            canEdit(project, parentOf(entry.path), true)
          return (
            <div key={entry.path}>
              <div
                className="ocean-tree-row"
                data-active={active}
                data-upload-directory={
                  isFolder ? entry.path : parentOf(entry.path)
                }
                data-drop-target={
                  isFolder && treeUpload.target?.directory === entry.path
                }
                data-drop-allowed={treeUpload.target?.allowed}
              >
                <button
                  type="button"
                  disabled={saving}
                  title={entry.name}
                  aria-current={active ? "true" : undefined}
                  aria-expanded={isFolder ? isOpen : undefined}
                  onClick={() => {
                    if (isFolder) selectDirectory(entry.path, true)
                    else if (entry.path !== path && mayLeave())
                      void openFile(entry.path)
                  }}
                >
                  {isFolder ? (
                    isOpen ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )
                  ) : (
                    <span className="ocean-tree-indent" />
                  )}
                  <Icon size={16} />
                  <span className="ocean-truncate">{entry.name}</span>
                </button>
                {isFolder && (
                  <FolderSessions
                    path={entry.path}
                    sessions={projectSessions.sessions}
                    stale={Boolean(projectSessions.error)}
                    onOpen={openDirectorySession}
                  />
                )}
                {(!isFolder || editable) && (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="ocean-tree-menu"
                        disabled={saving}
                        title={"Действия: " + entry.name}
                        aria-label={"Действия: " + entry.name}
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!isFolder && (
                        <DropdownMenuItem
                          disabled={Boolean(downloading)}
                          onSelect={() => void downloadEntry(entry)}
                        >
                          <Download size={15} /> Скачать
                        </DropdownMenuItem>
                      )}
                      {project.role === "owner" && (
                        <DropdownMenuItem onSelect={() => setSharing(entry)}>
                          Поделиться
                        </DropdownMenuItem>
                      )}
                      {editable && (
                        <>
                          <DropdownMenuItem
                            onSelect={() => editEntry(entry, false)}
                          >
                            Переименовать
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-red-600 dark:text-red-400"
                            onSelect={() => editEntry(entry, true)}
                          >
                            Удалить
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {isFolder && isOpen && (
                <div className="ocean-tree-branch">
                  {renderFolder(entry.path)}
                </div>
              )}
            </div>
          )
        })}
      </>
    )
  }

  return (
    <div
      className="ocean-panels"
      data-sidebar={sidebar && !full}
      data-chat={showChat}
    >
      {sidebar && !full && (
        <aside className="ocean-sidebar" aria-label="Файлы проекта">
          {navigation}
          <div className="ocean-sidebar-shortcuts">
            <button
              type="button"
              className="ocean-sidebar-action"
              onClick={() => setSearch(true)}
              disabled={saving}
            >
              <Search size={17} aria-hidden="true" /> Поиск <kbd>Ctrl K</kbd>
            </button>
            {!directoryReadOnly && (
              <button
                type="button"
                className="ocean-sidebar-action"
                onClick={() => add("file")}
                disabled={saving}
              >
                <FilePlus size={17} aria-hidden="true" /> Новый файл
              </button>
            )}
          </div>
          <div className="ocean-sidebar-header">
            <h2>Файлы</h2>
            {!directoryReadOnly && (
              <>
                <input
                  ref={uploadInput}
                  type="file"
                  multiple
                  hidden
                  onChange={event => {
                    const files = Array.from(event.target.files || [])
                    event.target.value = ""
                    if (files.length)
                      void uploadLocalFiles(files, directory, true)
                  }}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  title="Загрузить файл"
                  aria-label="Загрузить файл"
                  disabled={saving}
                  onClick={() => uploadInput.current?.click()}
                >
                  <Upload size={16} />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Новая папка"
                  aria-label="Новая папка"
                  disabled={saving}
                  onClick={() => add("directory")}
                >
                  <FolderPlus size={17} />
                </Button>
              </>
            )}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              title="Обновить файлы"
              aria-label="Обновить файлы"
              onClick={() => {
                for (const folder of [root, ...expanded]) void refresh(folder)
              }}
            >
              <RefreshCw size={16} />
            </Button>
          </div>
          {uploadError && (
            <p
              role="alert"
              className="ocean-tree-status ocean-upload-error ocean-error"
            >
              {uploadError}
            </p>
          )}
          {uploadStatus && (
            <p role="status" className="ocean-tree-status ocean-upload-status">
              {uploadStatus}
            </p>
          )}
          {downloading && (
            <p role="status" className="ocean-tree-status">
              Скачиваем {downloading}…
            </p>
          )}
          {downloadError && (
            <p role="alert" className="ocean-tree-status ocean-error">
              {downloadError}
            </p>
          )}
          <nav
            className="ocean-tree"
            aria-label="Дерево файлов"
            {...treeUpload.handlers}
          >
            <div
              className="ocean-tree-row"
              data-active={directory === root}
              data-upload-directory={root}
              data-drop-target={treeUpload.target?.directory === root}
              data-drop-allowed={treeUpload.target?.allowed}
            >
              <button
                type="button"
                title={root || project.name}
                onClick={() => selectDirectory(root)}
              >
                <span className="ocean-tree-indent" />
                <FolderOpen size={16} />{" "}
                <span className="ocean-truncate">
                  {root ? filename(root) : project.name}
                </span>
              </button>
              <FolderSessions
                path={root}
                sessions={projectSessions.sessions}
                stale={Boolean(projectSessions.error)}
                onOpen={openDirectorySession}
              />
            </div>
            <div className="ocean-tree-branch">{renderFolder(root)}</div>
            {project.role !== "owner" &&
              project.access?.every(grant => grant.kind !== "project") && (
                <p className="ocean-tree-status">
                  Вам доступны только выбранные папки и файлы.
                </p>
              )}
          </nav>
          {treeUpload.target && (
            <div
              className="ocean-upload-target"
              data-allowed={treeUpload.target.allowed}
              role="status"
            >
              <Upload size={16} aria-hidden="true" />
              <span>
                <strong>
                  {treeUpload.target.allowed
                    ? "Загрузить в папку"
                    : saving
                      ? "Дождитесь завершения операции"
                      : "Нет прав на загрузку"}
                </strong>
                {project.name}
                {treeUpload.target.directory &&
                  " / " + treeUpload.target.directory}
              </span>
            </div>
          )}
          <div ref={setAgentHost} />
        </aside>
      )}
      <main className={"ocean-editor" + (full ? " ocean-editor-full" : "")}>
        <header
          className="ocean-editor-header"
          style={office && full ? { display: "none" } : undefined}
        >
          <div className="ocean-file-label">
            {!sidebar && !full && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Панель файлов"
                onClick={() => setSidebar(true)}
              >
                <Menu size={21} />
              </Button>
            )}
            <span className="ocean-truncate" title={path || project.name}>
              {path ? filename(path) : project.name}
              {dirty && " •"}
            </span>
          </div>
          <div className="ocean-editor-actions">
            <LocalSyncControl api={api} userId={userId} project={project} />
            {!full && headerActions}
            {saved && <span role="status">Сохранено</span>}
            {!fileReadOnly && file?.text != null && (
              <Button
                size="sm"
                variant="ghost"
                disabled={!dirty || saving}
                onClick={() => void save()}
              >
                <Save size={15} />
                {saving ? "Сохраняем…" : "Сохранить"}
              </Button>
            )}
            {file && !office && (
              <Button
                size="icon"
                variant="ghost"
                title="Скачать файл"
                aria-label="Скачать файл"
                onClick={() => download(file)}
              >
                <Download size={18} />
              </Button>
            )}
            {path && !office && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={full ? "Свернуть редактор" : "Развернуть редактор"}
                onClick={() => setFull(value => !value)}
              >
                {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
              </Button>
            )}
          </div>
        </header>
        {path ? (
          <>
            {draftNotice && (
              <p className="ocean-file-notice" role="status">
                {draftNotice}
              </p>
            )}
            {fileError && (
              <div className="ocean-workspace-error" role="alert">
                {fileError}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    if (mayLeave()) {
                      storeDraft(draftKey(userId, id, path))
                      void openFile(path)
                    }
                  }}
                >
                  Открыть с сервера
                </Button>
              </div>
            )}
            {!file && !fileError && (
              <p className="ocean-empty" role="status">
                Открываем файл…
              </p>
            )}
            {file && file.text !== null && (
              <div className="ocean-document">
                <h1 title={path}>{filename(path)}</h1>
                <textarea
                  className="ocean-text-editor"
                  aria-label="Содержимое файла"
                  spellCheck={false}
                  value={text}
                  readOnly={fileReadOnly || (saving && !automaticSaving)}
                  onChange={event => {
                    editorState.current.text = event.target.value
                    editorState.current.dirty = event.target.value !== file.text
                    if (
                      !storeDraft(
                        draftKey(userId, id, path),
                        event.target.value !== file.text
                          ? {
                              revision: file.revision,
                              text: event.target.value
                            }
                          : undefined
                      )
                    )
                      setDraftNotice(
                        "Черновик не сохранён в браузере. Сохраните файл перед закрытием вкладки."
                      )
                    setText(event.target.value)
                    onDirty(event.target.value !== file.text)
                    setSaved(false)
                  }}
                  onKeyDown={event => {
                    if (
                      (event.ctrlKey || event.metaKey) &&
                      event.key.toLowerCase() === "s"
                    ) {
                      event.preventDefault()
                      void save()
                    }
                  }}
                />
              </div>
            )}
            {office && (
              <OfficeEditor
                key={officeVersion}
                api={api}
                project={id}
                path={office.path}
                content={office.content}
                revision={office.revision}
                expanded={full}
                readOnly={fileReadOnly}
                workspaceBusy={saving}
                onToggleExpanded={() => {
                  if (full && window.matchMedia("(max-width: 700px)").matches)
                    setSidebar(true)
                  setFull(value => !value)
                }}
                onDownloadFile={() => download(office)}
                onDirty={markOfficeDirty}
                onBusy={value => {
                  editorState.current.saving = value
                  setSaving(value)
                  onBusy(value)
                }}
                onConflict={async () => {
                  const remote = await readFile(api, id, office.path)
                  const source = fileSource(
                    api,
                    id,
                    office.path,
                    remote.revision
                  )
                  editorState.current.saving = false
                  publishFile(api, {
                    project: id,
                    path: office.path,
                    ...remote,
                    source
                  })
                  return source === "folder" ? remote.revision : undefined
                }}
                onSaved={(content, revision) =>
                  setFile(current =>
                    current ? { ...current, content, revision } : current
                  )
                }
              />
            )}
            {file && file.text === null && !office && (
              <div className="ocean-empty">
                <File size={34} />
                <h2>{filename(file.path)}</h2>
                <p>Этот формат можно скачать из проекта.</p>
                <Button variant="outline" onClick={() => download(file)}>
                  <Download size={16} /> Скачать файл
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="ocean-empty ocean-project-welcome">
            <OceanShell className="ocean-welcome-shell" />
            <span className="ocean-overline">{project.name}</span>
            <h1>Выберите файл</h1>
            <p>
              {directoryReadOnly
                ? "Откройте файл из дерева проекта."
                : "Откройте файл из дерева проекта или создайте новый."}
            </p>
            {!directoryReadOnly && (
              <div className="ocean-welcome-actions">
                <button onClick={() => add("file")}>
                  <FilePlus size={25} />
                  <strong>Создать файл</strong>
                  <span>Запишите идею или начните документ</span>
                </button>
                <button onClick={() => add("directory")}>
                  <FolderPlus size={25} />
                  <strong>Создать папку</strong>
                  <span>Соберите материалы в одном месте</span>
                </button>
              </div>
            )}
          </div>
        )}
      </main>
      {chatAllowed && (
        <AgentPanel
          api={api}
          userId={userId}
          project={id}
          directory={directory}
          readOnly={directoryReadOnly}
          chatAllowed={chatAllowed}
          sidebar={agentHost}
          visible={showChat}
          onVisible={setChat}
          onFiles={refreshVisible}
          requestedSession={sessionRequest}
          availableSessions={projectSessions.sessions}
          onSessionsChanged={projectSessions.refresh}
        />
      )}
      {search && (
        <FileSearch
          api={api}
          project={id}
          close={() => setSearch(false)}
          onOpen={next => {
            if (next !== path && !mayLeave()) return
            setSearch(false)
            if (next === path) return
            const parts = parentOf(next).split("/").filter(Boolean)
            const ancestors = parts.map((_, index) =>
              parts.slice(0, index + 1).join("/")
            )
            setExpanded(current => new Set([...current, ...ancestors]))
            for (const ancestor of ancestors)
              if (!folders[ancestor]?.entries) void refresh(ancestor)
            void openFile(next)
          }}
        />
      )}
      {action && (
        <ActionDialog action={action} close={() => setAction(undefined)} />
      )}
      {sharing && project.role === "owner" && (
        <ShareProject
          api={api}
          project={project}
          resource={{ target_kind: sharing.kind, path: sharing.path }}
          close={() => setSharing(undefined)}
        />
      )}
    </div>
  )
}
