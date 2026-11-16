"use client"

import { useEffect, useRef, useState } from "react"
import "@/public/terminal-assets/xterm.css"
import { Button } from "@/components/ui/button"
import { type OceanApi, errorMessage } from "@/lib/ocean/api"
import { sessionUrl, type Session } from "@/lib/ocean/sessions"
import { terminalRuntime, type BrowserTerminal } from "./terminal-runtime"
import { SessionHeaderControls } from "./session-header-controls"
import { wrappedTerminalLinks } from "./wrapped-terminal-links"

export function TerminalConsole({
  api,
  session,
  headerActions,
  onSession,
  onFiles
}: {
  api: OceanApi
  session: Session
  headerActions: HTMLElement | null
  onSession: (session: Session) => void
  onFiles: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [connection, setConnection] = useState("Подключение…")
  const [inputReady, setInputReady] = useState(false)
  const [exited, setExited] = useState(false)
  const sendInput = useRef<(data: string) => void>(() => {})
  const reconnect = useRef<() => void>(() => {})
  const currentStatus = useRef(session.status)
  const onSessionRef = useRef(onSession)
  useEffect(() => {
    currentStatus.current = session.status
    onSessionRef.current = onSession
  }, [session.status, onSession])

  useEffect(() => {
    if (session.status === "Stopped") return
    const controller = new AbortController()
    let pending = false
    const timer = setInterval(async () => {
      if (pending || document.hidden) return
      pending = true
      try {
        const latest = await api.request<Session>(sessionUrl(session.id), {
          signal: controller.signal
        })
        if (
          !controller.signal.aborted &&
          latest.status !== currentStatus.current
        )
          onSessionRef.current(latest)
      } catch {
        /* HTTP authentication handling belongs to OceanApi. */
      } finally {
        pending = false
      }
    }, 3000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [api, session.id, session.status])

  useEffect(() => {
    let disposed = false
    let terminal: BrowserTerminal | undefined
    let socket: WebSocket | undefined
    let observer: ResizeObserver | undefined
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined
    let stableTimer: ReturnType<typeof setTimeout> | undefined
    let ended = false
    let offset = 0
    let attached = false
    let attempts = 0
    const unconfirmed = new Set<string>()
    const stopped = () =>
      ["Stopping", "Stopped", "RecoveryRequired"].includes(
        currentStatus.current
      )

    async function initialize() {
      if (currentStatus.current === "Stopped") return
      try {
        const library = await terminalRuntime()
        if (disposed || !host.current) return
        terminal = new library.Terminal({
          cursorBlink: true,
          fontSize: 13,
          scrollback: 4000,
          theme: { background: "#171717", foreground: "#ededed" },
          disableStdin: true
        })
        const fit = new library.FitAddon.FitAddon()
        terminal.loadAddon(fit)
        const openLink = (event: MouseEvent, uri: string) => {
          try {
            const url = new URL(uri)
            if (["http:", "https:"].includes(url.protocol)) {
              event.preventDefault()
              window.open(url.href, "_blank", "noopener,noreferrer")
            }
          } catch {
            /* Ignore invalid terminal links. */
          }
        }
        terminal.open(host.current)
        terminal.registerLinkProvider({
          provideLinks: (y, callback) =>
            callback(wrappedTerminalLinks(terminal!, y, openLink))
        })
        terminal.loadAddon(new library.WebLinksAddon.WebLinksAddon(openLink))
        const size = () => {
          if (host.current?.clientWidth && host.current?.clientHeight) fit.fit()
        }
        observer = new ResizeObserver(size)
        observer.observe(host.current)
        sendInput.current = data => {
          if (!attached || socket?.readyState !== WebSocket.OPEN || stopped())
            return
          const bytes = new TextEncoder().encode(data)
          for (let start = 0; start < bytes.length; start += 8192) {
            const id = crypto.randomUUID()
            unconfirmed.add(id)
            socket.send(
              JSON.stringify({
                type: "input",
                id,
                content: btoa(
                  String.fromCharCode(...bytes.subarray(start, start + 8192))
                )
              })
            )
          }
        }
        terminal.onData(data => sendInput.current(data))
        terminal.attachCustomKeyEventHandler(event => {
          if (
            event.key !== "Escape" ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.shiftKey
          )
            return true
          if (event.type === "keydown") sendInput.current("\x1b")
          event.preventDefault()
          return false
        })
        terminal.onResize(({ cols, rows }) => {
          if (attached && socket?.readyState === WebSocket.OPEN && !stopped())
            socket.send(
              JSON.stringify({
                type: "resize",
                cols: Math.max(2, Math.min(500, cols)),
                rows: Math.max(2, Math.min(500, rows))
              })
            )
        })
        function connect() {
          if (disposed || stopped() || ended) return
          clearTimeout(reconnectTimer)
          if (unconfirmed.size) {
            setNotice(
              "Не весь ввод подтверждён. Неподтверждённый ввод не повторялся."
            )
            unconfirmed.clear()
          }
          if (socket) {
            socket.onclose = null
            socket.close()
          }
          attached = false
          setInputReady(false)
          setConnection("Подключение…")
          const ws = api.terminalSocket(session.id, offset)
          socket = ws
          ws.onmessage = message => {
            if (disposed || socket !== ws) return
            try {
              const frame = JSON.parse(message.data)
              if (frame.type === "attached") {
                attached = true
                clearTimeout(stableTimer)
                stableTimer = setTimeout(() => {
                  attempts = 0
                }, 10000)
                terminal!.options.disableStdin = false
                setInputReady(true)
                setConnection("Подключено")
                setError("")
                size()
                terminal!.focus()
              } else if (frame.type === "output") {
                if (frame.truncated)
                  terminal!.write(
                    "\r\n[Часть старого вывода уже недоступна]\r\n"
                  )
                terminal!.write(
                  Uint8Array.from(atob(frame.output), char =>
                    char.charCodeAt(0)
                  )
                )
                offset = frame.next_offset
              } else if (frame.type === "ack") unconfirmed.delete(frame.id)
              else if (frame.type === "exited") {
                ended = true
                attached = false
                terminal!.options.disableStdin = true
                setInputReady(false)
                setExited(true)
              } else if (frame.type === "error") {
                attached = false
                setInputReady(false)
                if (frame.code === "Unauthenticated") {
                  ended = true
                  api.expire()
                } else
                  setError("Связь с терминалом прервана (" + frame.code + ").")
              }
            } catch {
              setError("Не удалось прочитать ответ терминала")
            }
          }
          ws.onclose = () => {
            if (disposed || socket !== ws) return
            attached = false
            clearTimeout(stableTimer)
            terminal!.options.disableStdin = true
            setInputReady(false)
            setConnection("Нет связи")
            if (unconfirmed.size)
              setNotice(
                "Не весь ввод подтверждён. Неподтверждённый ввод не повторялся."
              )
            unconfirmed.clear()
            if (!ended && !stopped() && attempts < 3)
              reconnectTimer = setTimeout(() => {
                attempts++
                connect()
              }, 1500)
          }
          ws.onerror = () => {
            if (!disposed) setError("Не удалось подключиться к терминалу")
          }
        }
        reconnect.current = () => {
          attempts = 0
          connect()
        }
        size()
        connect()
      } catch (error) {
        if (!disposed) setError(errorMessage(error))
      }
    }
    void initialize()
    return () => {
      disposed = true
      attached = false
      clearTimeout(reconnectTimer)
      clearTimeout(stableTimer)
      observer?.disconnect()
      socket?.close()
      terminal?.dispose()
      sendInput.current = () => {}
      reconnect.current = () => {}
    }
  }, [api, session.id, session.epoch])

  const status =
    session.status === "Running" && exited ? "Exited" : session.status
  const label =
    status === "Stopped"
      ? "Остановлена"
      : status === "Stopping"
        ? "Завершается…"
        : status === "Exited"
          ? "Агент завершился"
          : status === "RecoveryRequired"
            ? "Требует проверки"
            : connection
  return (
    <>
      <SessionHeaderControls
        api={api}
        session={session}
        target={headerActions}
        status={status}
        label={label}
        title={session.scope || "Корень проекта"}
        readOnly={false}
        onSession={onSession}
        onFiles={onFiles}
        onError={setError}
      />
      {status === "Stopped" && (
        <p className="ocean-terminal-note">
          Терминальная сессия завершена. Для продолжения запустите новую.
        </p>
      )}
      <div
        className="ocean-terminal-host"
        ref={host}
        role="region"
        aria-label="Терминал агента"
        hidden={status === "Stopped"}
      />
      {status !== "Stopped" && (
        <div className="ocean-terminal-actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={!inputReady}
            onClick={() => sendInput.current("\x1b")}
          >
            Esc
          </Button>
          {!inputReady && (
            <Button
              size="sm"
              variant="ghost"
              disabled={stoppedStatus(status) || exited}
              onClick={() => reconnect.current()}
            >
              Подключиться
            </Button>
          )}
        </div>
      )}
      {error && status !== "Stopped" && (
        <p role="alert" className="ocean-error ocean-terminal-note">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="ocean-terminal-note">
          {notice}
        </p>
      )}
    </>
  )
}

function stoppedStatus(status: string) {
  return ["Stopping", "Stopped", "RecoveryRequired"].includes(status)
}
