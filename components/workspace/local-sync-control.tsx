"use client"
import { useEffect, useRef, useState } from "react"
import { FolderSync, Pause, Play, FolderOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from "@/components/ui/dialog"
import { type OceanApi, errorMessage } from "@/lib/ocean/api"
import { type Project } from "@/lib/ocean/projects"
import {
  LocalSync,
  loadSync,
  storeSync,
  type LocalDirectory,
  type SyncRecord,
  type SyncStatus
} from "@/lib/ocean/local-sync"

type PickerWindow = Window & {
  showDirectoryPicker?: (options: {
    mode: "readwrite"
    id: string
  }) => Promise<LocalDirectory>
}
export function LocalSyncControl({
  api,
  userId,
  project
}: {
  api: OceanApi
  userId: string
  project: Project
}) {
  const [open, setOpen] = useState(false)
  const [supported, setSupported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<SyncStatus>({
    folder: "",
    working: false,
    enabled: false
  })
  const record = useRef<SyncRecord>(undefined)
  const engine = useRef<LocalSync>(undefined)
  const mounted = useRef(true)
  const key = JSON.stringify([userId, project.id, project.access ?? []])
  async function activate(value: SyncRecord) {
    await engine.current?.stop()
    if (!mounted.current) return
    record.current = value
    value.enabled = true
    await storeSync(key, value)
    const current = new LocalSync(
      api,
      project,
      value,
      () => storeSync(key, value),
      next => {
        if (mounted.current) setState(next)
      }
    )
    engine.current = current
    setState({
      folder: value.directory.name,
      working: true,
      enabled: true,
      marker: value.marker
    })
    current.start()
  }
  useEffect(() => {
    mounted.current = true
    let cancelled = false
    queueMicrotask(async () => {
      const exists = !!(window as PickerWindow).showDirectoryPicker
      if (cancelled) return
      setSupported(exists)
      if (!exists) return
      try {
        const value = await loadSync(key)
        if (!value || cancelled) return
        record.current = value
        const permission = await value.directory.queryPermission({
          mode: "readwrite"
        })
        if (cancelled) return
        setState({
          folder: value.directory.name,
          working: false,
          enabled: false,
          marker: value.marker,
          permissionRequired: permission !== "granted"
        })
        if (value.enabled && permission === "granted" && !cancelled)
          await activate(value)
      } catch (error) {
        if (!cancelled)
          setState(current => ({ ...current, error: errorMessage(error) }))
      }
    })
    return () => {
      cancelled = true
      mounted.current = false
      void engine.current?.stop()
    }
    // Identity and access scope determine the saved directory, never another user's handle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key])
  async function choose() {
    const picker = (window as PickerWindow).showDirectoryPicker
    if (!picker || busy) return
    setBusy(true)
    try {
      const directory = await picker.call(window, {
        mode: "readwrite",
        id: "ocean-local-copy"
      })
      const previous = record.current
      const value =
        previous && (await directory.isSameEntry(previous.directory))
          ? previous
          : { directory, files: {}, directories: [], enabled: true }
      await activate(value)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setState(current => ({ ...current, error: errorMessage(error) }))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  async function resume() {
    const value = record.current
    if (!value) return
    setBusy(true)
    try {
      if (
        (await value.directory.requestPermission({ mode: "readwrite" })) !==
        "granted"
      )
        throw new Error("Нужно разрешить чтение и запись выбранной папки.")
      await activate(value)
    } catch (error) {
      setState(current => ({ ...current, error: errorMessage(error) }))
    } finally {
      setBusy(false)
    }
  }
  async function pause() {
    setBusy(true)
    try {
      await engine.current?.stop()
      if (record.current) {
        record.current.enabled = false
        await storeSync(key, record.current)
      }
      setState(current => ({ ...current, enabled: false, working: false }))
    } catch (error) {
      setState(current => ({ ...current, error: errorMessage(error) }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        aria-label="Синхронизация с компьютером"
        title={
          state.error ||
          (state.enabled
            ? "Синхронизация: " + state.folder
            : "Синхронизация с компьютером")
        }
      >
        <FolderSync
          size={16}
          className={
            state.enabled && state.working ? "animate-spin" : undefined
          }
        />
        <span className="ocean-sync-label">
          {state.error
            ? "Ошибка синхронизации"
            : state.enabled
              ? "Синхронизация включена"
              : "Синхронизация с ПК"}
        </span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="ocean-local-sync-dialog">
          <DialogHeader>
            <DialogTitle>Синхронизация с компьютером</DialogTitle>
            <DialogDescription>
              {project.role === "reader"
                ? "Выберите отдельную папку: файлы из Ocean будут обновляться на компьютере. Для обратной загрузки нужны права редактора."
                : "Выберите отдельную папку для этого проекта. Изменения будут передаваться в обе стороны, пока открыта страница Ocean."}
            </DialogDescription>
          </DialogHeader>
          <p>
            Приоритет версий: сервер → редактор Ocean → папка компьютера.
            Несохранённые правки редактора заменяются при получении новой
            серверной версии.
          </p>
          <p>
            Удаление файла или папки в Ocean удаляет и его копию на компьютере.
            Удалённый только на компьютере файл будет загружен из Ocean заново.
          </p>
          {!supported ? (
            <p role="status">
              Для доступа к папке нужен браузер с File System Access API,
              например Chrome или Edge.
            </p>
          ) : (
            <>
              {state.folder && (
                <p role="status">
                  <strong>{state.folder}</strong> ·{" "}
                  {state.enabled
                    ? state.working
                      ? state.phase || "Проверяем изменения…"
                      : "Синхронизация включена"
                    : state.permissionRequired
                      ? "Нужно разрешение браузера"
                      : "Пауза"}
                </p>
              )}
              {state.working && state.total !== undefined && (
                <p role="status">
                  {state.completed ?? 0} / {state.total}
                  {state.path ? " · " + state.path : ""}
                </p>
              )}
              {state.permissionRequired && (
                <p>
                  Нажмите «Разрешить доступ». Если браузер предлагает «Разрешать
                  при каждом посещении», выберите этот вариант для
                  автоматического возобновления. Разрешение контролирует
                  браузер.
                </p>
              )}
              {state.lastSuccess && (
                <p>
                  Проверено:{" "}
                  {new Date(state.lastSuccess).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit"
                  })}
                </p>
              )}
              {state.marker && (
                <p className="ocean-sync-marker">{state.marker}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void choose()}
                >
                  <FolderOpen size={16} />{" "}
                  {state.folder ? "Выбрать другую папку" : "Выбрать папку"}
                </Button>
                {state.folder && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void (state.enabled ? pause() : resume())}
                  >
                    {state.enabled ? <Pause size={16} /> : <Play size={16} />}{" "}
                    {state.enabled
                      ? "Приостановить"
                      : state.permissionRequired
                        ? "Разрешить доступ"
                        : "Возобновить"}
                  </Button>
                )}
              </div>
              <p>
                Пустой файл «1 saved at [время] │ [дата]» без .txt показывает
                последнюю успешную синхронизацию. Дата и время используют
                местный часовой пояс и формат браузера.
              </p>
            </>
          )}
          {state.error && (
            <p role="alert" className="ocean-error">
              {state.error}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
