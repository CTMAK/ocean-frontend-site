"use client"

import { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { ArrowLeft, Download, Maximize2, Save } from "lucide-react"
import { Button } from "@/components/ui/button"
import { OnlyOfficeManager } from "@/vendor/onlyoffice/core/onlyoffice-manager"
import {
  onlyofficeEventbus,
  type DocumentReadyData
} from "@/vendor/onlyoffice/core/eventbus"
import { ONLYOFFICE_EVENT_KEYS, type FileType } from "@/vendor/onlyoffice/const"
import { ApiError, errorMessage, type OceanApi } from "@/lib/ocean/api"
import { base64Bytes, fileBytes, writeFile } from "@/lib/ocean/projects"

export function OfficeEditor({
  api,
  project,
  path,
  content,
  revision: initialRevision,
  expanded,
  readOnly,
  workspaceBusy,
  onToggleExpanded,
  onDownloadFile,
  onDirty,
  onBusy,
  onSaved
}: {
  api: OceanApi
  project: string
  path: string
  content: string
  revision: string
  expanded: boolean
  readOnly: boolean
  workspaceBusy: boolean
  onToggleExpanded: () => void
  onDownloadFile: () => void
  onDirty: (value: boolean) => void
  onBusy: (value: boolean) => void
  onSaved: (content: string, revision: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const manager = useRef<OnlyOfficeManager>(null)
  const revision = useRef(initialRevision)
  const initialContent = useRef(content)
  const callbacks = useRef({ onDirty, onBusy })
  const [ready, setReady] = useState(false)
  const [dirty, setDirty] = useState(!content)
  const [saving, setSaving] = useState(false)
  const [autoSaving, setAutoSaving] = useState(false)
  const [autoError, setAutoError] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const savingRef = useRef(false)
  const dirtyRef = useRef(!content)
  const savedVersion = useRef(0)
  const pendingSave = useRef<{
    content: string
    revision: string
    version: number
  }>(undefined)
  const saveAction = useRef<(automatic: boolean) => Promise<void>>(
    async () => {}
  )
  const { resolvedTheme } = useTheme()
  const initialTheme = useRef(resolvedTheme)
  useEffect(() => {
    callbacks.current = { onDirty, onBusy }
  }, [onDirty, onBusy])
  useEffect(() => {
    let cancelled = false
    let instance: OnlyOfficeManager | undefined
    let unsubscribe: (() => void) | undefined
    const id = "ocean-office-" + crypto.randomUUID()
    const slot = document.createElement("div")
    const node = document.createElement("div")
    node.id = id
    slot.appendChild(node)
    host.current!.appendChild(slot)
    function onReady(data: DocumentReadyData) {
      if (!cancelled && data.instanceId === id) setReady(true)
    }
    onlyofficeEventbus.on(ONLYOFFICE_EVENT_KEYS.DOCUMENT_READY, onReady)
    const options = {
      containerId: id,
      fileType: path.split(".").at(-1)!.toUpperCase() as FileType,
      defaultFileName: path.split("/").at(-1)!,
      lang: "ru" as const,
      readOnly,
      theme:
        initialTheme.current === "dark"
          ? ("theme-dark" as const)
          : ("theme-white" as const)
    }
    async function open() {
      try {
        const bytes = initialContent.current
        instance = bytes
          ? await OnlyOfficeManager.createWithFile(
              options,
              new File([fileBytes(bytes)], options.defaultFileName)
            )
          : await OnlyOfficeManager.create(options)
        if (cancelled) instance.destroy()
        else {
          manager.current = instance
          savedVersion.current = instance.getEditor().getChangeVersion()
          if (!readOnly)
            unsubscribe = instance.getEditor().onContentChange(() => {
              dirtyRef.current = true
              setDirty(true)
              setSaved(false)
              callbacks.current.onDirty(true)
            })
          dirtyRef.current = !readOnly && !bytes
          callbacks.current.onDirty(!readOnly && !bytes)
        }
      } catch (error) {
        if (!cancelled) setError(errorMessage(error))
      }
    }
    void open()
    const timer = setInterval(() => {
      if (
        !readOnly &&
        instance &&
        (instance.getEditor().isDirty() ||
          instance.getEditor().getChangeVersion() !== savedVersion.current)
      ) {
        dirtyRef.current = true
        setDirty(true)
        setSaved(false)
        callbacks.current.onDirty(true)
      }
    }, 300)
    return () => {
      cancelled = true
      clearInterval(timer)
      unsubscribe?.()
      onlyofficeEventbus.off(ONLYOFFICE_EVENT_KEYS.DOCUMENT_READY, onReady)
      instance?.destroy()
      slot.remove()
      manager.current = null
      callbacks.current.onDirty(false)
    }
  }, [path, readOnly])

  async function save(automatic = false) {
    const instance = manager.current
    if (readOnly || !instance || !ready || savingRef.current || workspaceBusy)
      return
    if (
      automatic &&
      !dirtyRef.current &&
      !instance.getEditor().isDirty() &&
      instance.getEditor().getChangeVersion() === savedVersion.current
    )
      return
    savingRef.current = true
    setSaving(true)
    setAutoSaving(automatic)
    callbacks.current.onBusy(true)
    setError("")
    try {
      if (!pendingSave.current) {
        const version = instance.getEditor().getChangeVersion()
        const exported = await instance.exportAsBlob()
        if (exported.isOriginalFileFallback)
          throw new Error(
            "Редактор не смог экспортировать правки. Сохранение отменено."
          )
        pendingSave.current = {
          content: base64Bytes(
            new Uint8Array(await exported.blob.arrayBuffer())
          ),
          revision: revision.current,
          version
        }
      }
      const snapshot = pendingSave.current
      const result = await writeFile(
        api,
        project,
        path,
        snapshot.content,
        snapshot.revision
      )
      if (manager.current !== instance) return
      revision.current = result.revision
      pendingSave.current = undefined
      savedVersion.current = snapshot.version
      const changed =
        instance.getEditor().getChangeVersion() !== snapshot.version ||
        instance.getEditor().isDirty()
      dirtyRef.current = changed
      onSaved(snapshot.content, result.revision)
      setDirty(changed)
      callbacks.current.onDirty(changed)
      setSaved(!changed)
      setAutoError(false)
    } catch (error) {
      // Keep an uncertain write's exact bytes/revision for the OceanApi journal retry.
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.problem.code !== "RecoveryRequired"
      )
        pendingSave.current = undefined
      if (manager.current !== instance) return
      setAutoError(automatic)
      setError(errorMessage(error))
      dirtyRef.current = true
      setDirty(true)
      callbacks.current.onDirty(true)
    } finally {
      savingRef.current = false
      setSaving(false)
      setAutoSaving(false)
      callbacks.current.onBusy(false)
    }
  }

  useEffect(() => {
    saveAction.current = save
  })
  useEffect(() => {
    const timer = setInterval(() => {
      void saveAction.current(true)
    }, 15000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section className="ocean-office">
      <header className="ocean-office-actions">
        <Button
          size="icon"
          variant="ghost"
          className="ocean-office-icon"
          aria-label={
            expanded ? "Вернуться к проекту" : "Развернуть на всё окно"
          }
          title={expanded ? "Вернуться к проекту" : "Развернуть на всё окно"}
          onClick={onToggleExpanded}
        >
          {expanded ? <ArrowLeft size={18} /> : <Maximize2 size={18} />}
        </Button>
        <div className="ocean-office-title">
          <h1 className="ocean-truncate" title={path}>
            {path.split("/").at(-1)}
          </h1>
          <small role="status" className="ocean-truncate">
            {!ready
              ? "Загружаем ONLYOFFICE…"
              : readOnly
                ? "Только просмотр"
                : autoSaving
                  ? "Автосохранение…"
                  : saved
                    ? "Сохранено в проект"
                    : dirty
                      ? autoError
                        ? "Автосохранение не удалось · правки в редакторе"
                        : "Есть несохранённые правки · автосохранение каждые 15 с"
                      : "ONLYOFFICE"}
          </small>
        </div>
        {!readOnly && (
          <Button
            size="sm"
            className="ocean-primary"
            disabled={!ready || saving || workspaceBusy}
            onClick={() => void save()}
            aria-label={saving ? "Сохраняем…" : "Сохранить в проект"}
          >
            <Save size={15} />
            <span>{saving ? "Сохраняем…" : "Сохранить"}</span>
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="ocean-office-icon"
          disabled={saving || (!ready && !content)}
          aria-label={ready && !readOnly ? "Скачать правки" : "Скачать файл"}
          title={ready && !readOnly ? "Скачать правки" : "Скачать файл"}
          onClick={() => {
            if (!ready || readOnly) {
              onDownloadFile()
              return
            }
            void manager.current
              ?.downloadExport()
              .catch(error => setError(errorMessage(error)))
          }}
        >
          <Download size={18} />
        </Button>
      </header>
      {error && (
        <p role={autoError ? "status" : "alert"} className="ocean-error">
          {autoError && "Не удалось сохранить автоматически. "}
          {error} При конфликте скачайте правки и заново откройте файл из
          проекта.
        </p>
      )}
      <div className="ocean-office-viewport" aria-busy={saving}>
        <div className="ocean-office-host onlyoffice-container" ref={host} />
        {saving && !autoSaving && <div className="ocean-office-saving" />}
      </div>
    </section>
  )
}
