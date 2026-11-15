"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { AgentPanel } from "@/components/chat/agent-panel"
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
  MoreHorizontal,
  RefreshCw,
  Save,
  Upload
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import {
  base64Text,
  base64Bytes,
  createDirectory,
  deleteEntry,
  fileBytes,
  listDirectory,
  readFile,
  renameEntry,
  writeFile,
  type Entry,
  type Project
} from "@/lib/ocean/projects"
import { ActionDialog, type Action } from "./action-dialog"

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

function download(document: Document) {
  const url = URL.createObjectURL(new Blob([fileBytes(document.content)]))
  const link = window.document.createElement("a")
  link.href = url
  link.download = filename(document.path)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ProjectFiles({
  api,
  project,
  readOnly,
  sidebar,
  setSidebar,
  chat,
  setChat,
  onDirty,
  onBusy
}: {
  api: OceanApi
  project: Project
  readOnly: boolean
  sidebar: boolean
  setSidebar: (visible: boolean) => void
  chat: boolean
  setChat: (visible: boolean) => void
  onDirty: (dirty: boolean) => void
  onBusy: (busy: boolean) => void
}) {
  const id = project.id
  const [folders, setFolders] = useState<Record<string, FolderState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [directory, setDirectory] = useState("")
  const [path, setPath] = useState("")
  const [file, setFile] = useState<Document>()
  const [text, setText] = useState("")
  const [fileError, setFileError] = useState("")
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [full, setFull] = useState(false)
  const [officeDirty, setOfficeDirty] = useState(false)
  const [officeVersion, setOfficeVersion] = useState(0)
  const [agentHost, setAgentHost] = useState<HTMLDivElement | null>(null)
  const [action, setAction] = useState<Action>()
  const [uploadError, setUploadError] = useState("")
  const uploadInput = useRef<HTMLInputElement>(null)
  const folderReads = useRef(new Map<string, AbortController>())
  const fileRead = useRef<AbortController>(null)
  const dirty = officeDirty || (file?.text != null && text !== file.text)
  const office = file && officeType(file.path) ? file : undefined
  const markOfficeDirty = useCallback(
    (value: boolean) => {
      setOfficeDirty(value)
      onDirty(value)
    },
    [onDirty]
  )

  const refresh = useCallback(
    async (folder: string) => {
      const reads = folderReads.current
      reads.get(folder)?.abort()
      const controller = new AbortController()
      reads.set(folder, controller)
      try {
        const entries = await listDirectory(api, id, folder, controller.signal)
        if (!controller.signal.aborted)
          setFolders(current => ({ ...current, [folder]: { entries } }))
      } catch (error) {
        if (!controller.signal.aborted)
          setFolders(current => ({
            ...current,
            [folder]: { ...current[folder], error: errorMessage(error) }
          }))
      } finally {
        if (reads.get(folder) === controller) reads.delete(folder)
      }
    },
    [api, id]
  )

  const refreshVisible = useCallback(() => {
    for (const folder of ["", ...expanded]) {
      if (!folderReads.current.has(folder)) void refresh(folder)
    }
  }, [expanded, refresh])

  useEffect(() => {
    const reads = folderReads.current
    void refresh("")
    return () => {
      for (const controller of reads.values()) controller.abort()
      fileRead.current?.abort()
      onDirty(false)
      onBusy(false)
    }
  }, [refresh, onDirty, onBusy])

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

  async function openFile(next: string) {
    fileRead.current?.abort()
    const controller = new AbortController()
    fileRead.current = controller
    setDirectory(parentOf(next))
    setPath(next)
    if (next !== path) setFull(Boolean(officeType(next)))
    setFile(undefined)
    setFileError("")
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
      setFile({
        ...data,
        path: next,
        text: value,
        crlf: original?.includes("\r\n") ?? false
      })
      setText(value ?? "")
    } catch (error) {
      if (!controller.signal.aborted) setFileError(errorMessage(error))
    }
  }

  async function save() {
    if (readOnly) return
    if (!file || !dirty || saving) return
    setSaving(true)
    onBusy(true)
    setFileError("")
    try {
      const content = base64Text(
        file.crlf ? text.replaceAll("\n", "\r\n") : text
      )
      const { revision } = await writeFile(
        api,
        id,
        file.path,
        content,
        file.revision
      )
      setFile({ ...file, revision, content, text })
      onDirty(false)
      setSaved(true)
    } catch (error) {
      setFileError(errorMessage(error))
    } finally {
      setSaving(false)
      onBusy(false)
    }
  }

  function add(kind: Entry["kind"]) {
    if (readOnly) return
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

  async function uploadLocalFile(local: File) {
    if (readOnly) return
    if (!mayLeave()) return
    setUploadError("")
    setSaving(true)
    onBusy(true)
    try {
      if (local.size > 16 * 1024 * 1024)
        throw new Error("Максимальный размер файла — 16 МБ")
      const target = childPath(directory, local.name)
      const content = base64Bytes(new Uint8Array(await local.arrayBuffer()))
      await writeFile(api, id, target, content, null)
      await refresh(directory)
      await openFile(target)
    } catch (error) {
      setUploadError(errorMessage(error))
    } finally {
      setSaving(false)
      onBusy(false)
    }
  }

  function editEntry(entry: Entry, remove: boolean) {
    if (readOnly) return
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
          return (
            <div key={entry.path}>
              <div className="ocean-tree-row" data-active={active}>
                <button
                  type="button"
                  disabled={saving}
                  title={entry.name}
                  aria-current={active ? "true" : undefined}
                  aria-expanded={isFolder ? isOpen : undefined}
                  onClick={() => {
                    if (isFolder) selectDirectory(entry.path, true)
                    else if (entry.path === office?.path) setFull(true)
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
                {!readOnly && (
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
      data-chat={chat && !full}
    >
      {sidebar && !full && (
        <aside className="ocean-sidebar" aria-label="Файлы проекта">
          <div className="ocean-sidebar-header">
            <h2>Файлы</h2>
            {!readOnly && (
              <>
                <input
                  ref={uploadInput}
                  type="file"
                  hidden
                  onChange={event => {
                    const local = event.target.files?.[0]
                    event.target.value = ""
                    if (local) void uploadLocalFile(local)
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
                  title="Новый файл"
                  aria-label="Новый файл"
                  disabled={saving}
                  onClick={() => add("file")}
                >
                  <FilePlus size={17} />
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
                for (const folder of ["", ...expanded]) void refresh(folder)
              }}
            >
              <RefreshCw size={16} />
            </Button>
          </div>
          {uploadError && (
            <p role="alert" className="ocean-tree-status ocean-error">
              {uploadError}
            </p>
          )}
          <nav className="ocean-tree" aria-label="Дерево файлов">
            <div className="ocean-tree-row" data-active={!directory}>
              <button
                type="button"
                title={project.name}
                onClick={() => selectDirectory("")}
              >
                <span className="ocean-tree-indent" />
                <FolderOpen size={16} />{" "}
                <span className="ocean-truncate">{project.name}</span>
              </button>
            </div>
            <div className="ocean-tree-branch">{renderFolder("")}</div>
          </nav>
          <div ref={setAgentHost} />
        </aside>
      )}
      <main className={"ocean-editor" + (full ? " ocean-editor-full" : "")}>
        {path ? (
          <>
            {!office && (
              <div className="ocean-editor-header">
                <div className="ocean-file-label">
                  <FileText size={20} />
                  <div className="ocean-truncate">
                    <h1 className="ocean-truncate" title={path}>
                      {filename(path)}
                      {dirty && " •"}
                    </h1>
                    {parentOf(path) && (
                      <p className="ocean-truncate">{parentOf(path)}</p>
                    )}
                  </div>
                </div>
                <div className="ocean-editor-actions">
                  {saved && <span role="status">Сохранено</span>}
                  {!readOnly && file?.text != null && (
                    <Button
                      size="sm"
                      className="ocean-primary"
                      disabled={!dirty || saving}
                      onClick={() => void save()}
                    >
                      <Save size={15} /> {saving ? "Сохраняем…" : "Сохранить"}
                    </Button>
                  )}
                  {file && (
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
                  <Button
                    size="icon"
                    variant="ghost"
                    title={full ? "Свернуть редактор" : "Развернуть редактор"}
                    aria-label={
                      full ? "Свернуть редактор" : "Развернуть редактор"
                    }
                    onClick={() => setFull(value => !value)}
                  >
                    {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                  </Button>
                </div>
              </div>
            )}
            {fileError && (
              <div className="ocean-workspace-error" role="alert">
                {fileError}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    if (mayLeave()) void openFile(path)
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
              <textarea
                className="ocean-text-editor"
                aria-label="Содержимое файла"
                spellCheck={false}
                value={text}
                readOnly={readOnly || saving}
                onChange={event => {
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
                readOnly={readOnly}
                onToggleExpanded={() => {
                  if (full && window.matchMedia("(max-width: 700px)").matches)
                    setSidebar(true)
                  setFull(value => !value)
                }}
                onDownloadFile={() => download(office)}
                onDirty={markOfficeDirty}
                onBusy={value => {
                  setSaving(value)
                  onBusy(value)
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
            <div className="ocean-welcome-icon">
              <FolderOpen size={38} />
            </div>
            <span className="ocean-overline">{project.name}</span>
            <h1>Выберите файл</h1>
            <p>
              {readOnly
                ? "Откройте файл из дерева проекта."
                : "Откройте файл из дерева проекта или создайте новый."}
            </p>
            {!readOnly && (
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
      <AgentPanel
        api={api}
        project={id}
        directory={directory}
        readOnly={readOnly}
        sidebar={agentHost}
        visible={chat && !full}
        onVisible={setChat}
        onFiles={refreshVisible}
      />
      {action && (
        <ActionDialog action={action} close={() => setAction(undefined)} />
      )}
    </div>
  )
}
