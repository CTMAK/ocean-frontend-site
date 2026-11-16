"use client"

import { useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { type OceanApi, errorMessage } from "@/lib/ocean/api"
import { lifecycle, type Session } from "@/lib/ocean/sessions"

export function SessionHeaderControls({
  api,
  session,
  target,
  status,
  label,
  title,
  readOnly,
  onSession,
  onFiles,
  onError
}: {
  api: OceanApi
  session: Session
  target: HTMLElement | null
  status: string
  label: string
  title?: string
  readOnly: boolean
  onSession: (session: Session) => void
  onFiles: () => void
  onError: (message: string) => void
}) {
  const [stopping, setStopping] = useState(false)
  const canStop = ["Running", "Exited", "RecoveryRequired"].includes(status)
  if (!target) return null
  return createPortal(
    <>
      <span className="ocean-session-status" role="status" title={title}>
        {label}
      </span>
      {!readOnly && (canStop || status === "Stopping") && (
        <Button
          size="sm"
          variant="ghost"
          aria-label="Завершить сессию"
          disabled={stopping || !canStop}
          onClick={async () => {
            if (!confirm("Завершить сессию агента? История сохранится.")) return
            setStopping(true)
            onError("")
            try {
              const next = await lifecycle(api, session, "stop")
              onSession(next)
              onFiles()
            } catch (error) {
              onError(errorMessage(error))
            } finally {
              setStopping(false)
            }
          }}
        >
          {stopping || status === "Stopping" ? "Завершаем…" : "Завершить"}
        </Button>
      )}
    </>,
    target
  )
}
