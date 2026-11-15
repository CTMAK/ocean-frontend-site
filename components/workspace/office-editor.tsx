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
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import { base64Bytes, fileBytes, writeFile } from "@/lib/ocean/projects"

export function OfficeEditor({
  api,
  project,
  path,
  content,
  revision: initialRevision,
  expanded,
  readOnly,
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
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const { resolvedTheme } = useTheme()
  const initialTheme = useRef(resolvedTheme)
  useEffect(() => {
    callbacks.current = { onDirty, onBusy }
  }, [onDirty, onBusy])
  useEffect(() => {
    let cancelled = false
    let instance: OnlyOfficeManager | undefined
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
          callbacks.current.onDirty(!readOnly && !bytes)
        }
      } catch (error) {
        if (!cancelled) setError(errorMessage(error))
      }
    }
    void open()
    const timer = setInterval(() => {
      if (!readOnly && instance?.getEditor().isDirty()) {
        setDirty(true)
        setSaved(false)
        callbacks.current.onDirty(true)
      }
    }, 300)
    return () => {
      cancelled = true
      clearInterval(timer)
      onlyofficeEventbus.off(ONLYOFFICE_EVENT_KEYS.DOCUMENT_READY, onReady)
      instance?.destroy()
      slot.remove()
      manager.current = null
      callbacks.current.onDirty(false)
    }
  }, [path, readOnly])

  async function save() {
    if (readOnly || !manager.current || !ready || saving) return
    setSaving(true)
    callbacks.current.onBusy(true)
    setError("")
    try {
      const exported = await manager.current.exportAsBlob()
      if (exported.isOriginalFileFallback)
        throw new Error(
          "Редактор не смог экспортировать правки. Сохранение отменено."
        )
      const encoded = base64Bytes(
        new Uint8Array(await exported.blob.arrayBuffer())
      )
      const result = await writeFile(
        api,
        project,
        path,
        encoded,
        revision.current
      )
      revision.current = result.revision
      onSaved(encoded, result.revision)
      setDirty(false)
      callbacks.current.onDirty(false)
      setSaved(true)
    } catch (error) {
      setError(errorMessage(error))
      setDirty(true)
      callbacks.current.onDirty(true)
    } finally {
      setSaving(false)
      callbacks.current.onBusy(false)
    }
  }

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
                : saved
                  ? "Сохранено в проект"
                  : dirty
                    ? "Есть несохранённые правки"
                    : "ONLYOFFICE"}
          </small>
        </div>
        {!readOnly && (
          <Button
            size="sm"
            className="ocean-primary"
            disabled={!ready || saving}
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
        <p role="alert" className="ocean-error">
          {error} При конфликте скачайте правки и заново откройте файл из
          проекта.
        </p>
      )}
      <div className="ocean-office-viewport" aria-busy={saving}>
        <div className="ocean-office-host onlyoffice-container" ref={host} />
        {saving && <div className="ocean-office-saving" />}
      </div>
    </section>
  )
}
