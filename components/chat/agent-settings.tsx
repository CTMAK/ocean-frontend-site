"use client"

import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import {
  agents,
  type Agent,
  type AgentConfig,
  type Session
} from "@/lib/ocean/sessions"
import { AgentAccount } from "./agent-account"
import { AgentIcon } from "@/components/brand/agent-icon"

export function AgentSettings({
  api,
  agent,
  accountSession,
  startSession,
  close
}: {
  api: OceanApi
  agent: Agent
  accountSession?: Session
  startSession: (agent: Agent) => Promise<Session | undefined>
  close: () => void
}) {
  const [config, setConfig] = useState<AgentConfig>()
  const [content, setContent] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [tab, setTab] = useState<"account" | "config">("account")
  const [started, setStarted] = useState<Session>()
  const [starting, setStarting] = useState(false)
  const [connection, setConnection] = useState<{ connected: boolean }>()
  const ids = useId()
  const currentSession = started || accountSession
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
  useEffect(() => {
    const controller = new AbortController()
    api
      .request<{ items: { agent_type: Agent; connected: boolean }[] }>(
        "/agent-connections",
        { signal: controller.signal }
      )
      .then(result => {
        if (!controller.signal.aborted)
          setConnection(result.items.find(item => item.agent_type === agent))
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
          !starting &&
          (!config ||
            config.content === content ||
            confirm("Закрыть настройки без сохранения?"))
        )
          close()
      }}
    >
      <DialogContent className="ocean-settings-dialog">
        <DialogHeader>
          <DialogTitle className="ocean-settings-title">
            <AgentIcon agent={agent} />
            Настройки {agents[agent]}
          </DialogTitle>
          <DialogDescription>
            Аккаунт и личная конфигурация агента.
          </DialogDescription>
        </DialogHeader>
        <div
          className="ocean-settings-tabs"
          role="tablist"
          aria-label="Раздел настроек"
          onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return
            event.preventDefault()
            const next = tab === "account" ? "config" : "account"
            setTab(next)
            document.getElementById(ids + "-" + next)?.focus()
          }}
        >
          {(["account", "config"] as const).map(value => (
            <button
              key={value}
              type="button"
              role="tab"
              id={ids + "-" + value}
              aria-controls={ids + "-panel-" + value}
              aria-selected={tab === value}
              tabIndex={tab === value ? 0 : -1}
              disabled={busy || starting}
              onClick={() => setTab(value)}
            >
              {value === "account" ? "Аккаунт" : "Конфигурация"}
            </button>
          ))}
        </div>
        {tab === "account" && (
          <div
            role="tabpanel"
            id={ids + "-panel-account"}
            aria-labelledby={ids + "-account"}
          >
            {currentSession ? (
              <AgentAccount
                key={currentSession.id + ":" + currentSession.epoch}
                api={api}
                session={currentSession}
              />
            ) : (
              <>
                <p>
                  {connection?.connected
                    ? "Аккаунт ранее подключался. Для проверки и нового входа нужна работающая сессия."
                    : "Подключите аккаунт для работы с агентом."}
                </p>
                <p className="ocean-settings-hint">
                  Вход выполняется через агент в выбранной директории. Если
                  подходящая сессия уже работает, она используется повторно.
                </p>
                <Button
                  className="ocean-primary"
                  disabled={starting}
                  onClick={async () => {
                    setStarting(true)
                    setError("")
                    try {
                      const session = await startSession(agent)
                      if (!session)
                        throw new Error("Не удалось запустить сессию для входа")
                      setStarted(session)
                    } catch (error) {
                      setError(errorMessage(error))
                    } finally {
                      setStarting(false)
                    }
                  }}
                >
                  {starting ? "Запускаем…" : "Запустить сессию для входа"}
                </Button>
              </>
            )}
          </div>
        )}
        {tab === "config" && (
          <div
            role="tabpanel"
            id={ids + "-panel-config"}
            aria-labelledby={ids + "-config"}
          >
            <p className="ocean-settings-hint">
              {config?.filename} · Применяется к новым сессиям. При
              возобновлении сохраняется прежняя конфигурация.
            </p>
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
          </div>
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
