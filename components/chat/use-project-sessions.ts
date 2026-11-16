"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { type OceanApi, errorMessage } from "@/lib/ocean/api"
import { listProjectSessions, type Session } from "@/lib/ocean/sessions"

export function useProjectSessions(
  api: OceanApi,
  project: string,
  enabled: boolean
) {
  const [sessions, setSessions] = useState<Session[]>([])
  const [error, setError] = useState("")
  const pending = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    if (!enabled || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    try {
      const items = await listProjectSessions(api, project, controller.signal)
      if (!controller.signal.aborted) {
        setSessions(items)
        setError("")
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(errorMessage(error))
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }, [api, project, enabled])

  useEffect(() => {
    let disposed = false
    queueMicrotask(() => {
      if (!disposed) void refresh()
    })
    const visible = () => {
      if (!document.hidden) void refresh()
    }
    const timer = setInterval(visible, 5000)
    document.addEventListener("visibilitychange", visible)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", visible)
      pending.current?.abort()
      pending.current = null
    }
  }, [refresh])

  return {
    sessions: enabled ? sessions : [],
    error: enabled ? error : "",
    refresh
  }
}
