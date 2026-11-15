"use client"

import { useEffect, useRef, useState } from "react"
import { OceanApi } from "@/lib/ocean/api"
import { type ChatEvent, type ChatState } from "@/lib/ocean/chat"
import { type Session } from "@/lib/ocean/sessions"

export function useChat(api: OceanApi, session: Session) {
  const [events, setEvents] = useState<ChatEvent[]>([])
  const [state, setState] = useState<ChatState>({
    status: session.status,
    alive: false,
    agent_connected: false,
    turns: []
  })
  const [connection, setConnection] = useState("Подключаемся…")
  const [error, setError] = useState("")
  const cursor = useRef(0)

  useEffect(() => {
    let disposed = false
    let socket: WebSocket | undefined
    let timer: ReturnType<typeof setTimeout>
    let ping: ReturnType<typeof setInterval>
    let retries = 0
    let permanent = false
    let status = session.status
    function connect() {
      if (disposed) return
      setConnection(
        cursor.current ? "Восстанавливаем соединение…" : "Подключаемся…"
      )
      socket = api.chatSocket(session.id, cursor.current)
      socket.onopen = () => {
        ping = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN)
            socket.send(JSON.stringify({ type: "ping" }))
        }, 15000)
      }
      socket.onmessage = message => {
        if (disposed) return
        try {
          const frame = JSON.parse(message.data)
          if (frame.type === "attached") {
            retries = 0
            setConnection("Подключено")
            setError("")
          } else if (frame.type === "event") {
            const event: ChatEvent = frame.event
            if (event.sequence <= cursor.current) return
            cursor.current = event.sequence
            setEvents(previous => [...previous, event])
          } else if (frame.type === "state") {
            status = frame.status
            setState(frame)
          } else if (frame.type === "error") {
            setError("Чат: " + frame.code)
            if (
              ["Unauthenticated", "NotFound", "UseTechnicalTerminal"].includes(
                frame.code
              )
            ) {
              permanent = true
              if (frame.code === "Unauthenticated") api.expire()
            }
          }
        } catch {
          setError("Получено некорректное событие чата")
        }
      }
      socket.onclose = () => {
        clearInterval(ping)
        if (disposed) return
        setConnection("Связь прервана")
        setState(previous => ({ ...previous, agent_connected: false }))
        if (!permanent && ["Running", "Exited"].includes(status))
          timer = setTimeout(connect, Math.min(1500 * 2 ** retries++, 15000))
      }
      socket.onerror = () =>
        setError("Не удалось подключиться к чату. Повторяем подключение…")
    }
    queueMicrotask(connect)
    const close = () => {
      disposed = true
      clearTimeout(timer)
      clearInterval(ping)
      socket?.close()
    }
    window.addEventListener("pagehide", close)
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) { disposed = false; connect() }
    }
    window.addEventListener("pageshow", restore)
    return () => {
      close()
      window.removeEventListener("pagehide", close)
      window.removeEventListener("pageshow", restore)
    }
  }, [api, session.id, session.status])

  const ready = events.some(
    event =>
      event.kind === "ready" &&
      (session.epoch <= 1 || event.data.epoch === session.epoch)
  )
  return { events, state, connection, error, ready }
}
