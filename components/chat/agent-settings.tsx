"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import { agents, type Agent, type AgentConfig } from "@/lib/ocean/sessions"

export function AgentSettings({
  api,
  agent,
  close
}: {
  api: OceanApi
  agent: Agent
  close: () => void
}) {
  const [config, setConfig] = useState<AgentConfig>()
  const [content, setContent] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    api
      .request<AgentConfig>("/agent-settings/" + agent, {
        signal: controller.signal
      })
      .then(config => {
        setConfig(config)
        setContent(config.content)
      })
      .catch(error => {
        if (!controller.signal.aborted) setError(errorMessage(error))
      })
    return () => controller.abort()
  }, [api, agent])
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (
          !open &&
          !busy &&
          (!config ||
            config.content === content ||
            confirm("Закрыть настройки без сохранения?"))
        )
          close()
      }}
    >
      <DialogContent className="ocean-settings-dialog">
        <DialogHeader>
          <DialogTitle>Настройки {agents[agent]}</DialogTitle>
          <DialogDescription>
            {config?.filename} · Применяются к новым сессиям. При возобновлении
            сохраняется прежняя конфигурация.
          </DialogDescription>
        </DialogHeader>
        {config ? (
          <form
            onSubmit={async event => {
              event.preventDefault()
              setBusy(true)
              setError("")
              setSaved(false)
              try {
                if (new TextEncoder().encode(content).length > 65536)
                  throw new Error("Настройки должны быть меньше 64 КБ")
                const next = await api.request<AgentConfig>(
                  "/agent-settings/" + agent,
                  {
                    method: "PUT",
                    body: { content, expected_revision: config.revision }
                  }
                )
                setConfig(next)
                setSaved(true)
              } catch (error) {
                setError(errorMessage(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            <label className="sr-only" htmlFor="agent-config">
              Конфигурация агента
            </label>
            <textarea
              id="agent-config"
              className="ocean-config-editor"
              value={content}
              spellCheck={false}
              disabled={busy}
              onChange={event => {
                setContent(event.target.value)
                setSaved(false)
              }}
            />
            <Button disabled={busy || config.content === content}>
              {busy ? "Сохраняем…" : "Сохранить конфигурацию"}
            </Button>
            {saved && <p role="status">Настройки сохранены</p>}
          </form>
        ) : (
          <p>Загрузка настроек…</p>
        )}
        {error && (
          <p role="alert" className="ocean-error">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
