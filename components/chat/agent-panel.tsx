"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { MessageSquare, Settings, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AgentIcon } from "@/components/brand/agent-icon"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import {
  agents,
  getSession,
  launchSession,
  lifecycle,
  listProjectSessions,
  listSessions,
  modeOf,
  type Agent,
  type Session,
  type SessionMode
} from "@/lib/ocean/sessions"
import { AgentSettings } from "./agent-settings"
import { Conversation } from "./conversation"
import { TerminalConsole } from "./terminal-console"
import { SessionModeSwitch } from "./session-mode-switch"

function AgentChoices({
  busy,
  onStart
}: {
  busy: boolean
  onStart: (agent: Agent) => Promise<void>
}) {
  return (Object.keys(agents) as Agent[]).map(agent => (
    <Button
      key={agent}
      variant="outline"
      disabled={busy}
      onClick={() => void onStart(agent)}
    >
      <AgentIcon agent={agent} />
      {agents[agent]}
    </Button>
  ))
}

export function AgentPanel({
  api,
  userId,
  project,
  directory,
  readOnly,
  chatAllowed,
  sidebar,
  visible,
  onVisible,
  onFiles,
  requestedSession,
  availableSessions,
  onSessionsChanged
}: {
  api: OceanApi
  userId: string
  project: string
  directory: string
  readOnly: boolean
  chatAllowed: boolean
  sidebar: HTMLDivElement | null
  visible: boolean
  onVisible: (value: boolean) => void
  onFiles: () => void
  requestedSession?: { session: Session }
  availableSessions: Session[]
  onSessionsChanged: () => Promise<void>
}) {
  const [sessions, setSessions] = useState<Session[]>([])
  const [session, setSession] = useState<Session>()
  const [mode, setMode] = useState<SessionMode>("chat")
  const [settings, setSettings] = useState<Agent>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(
    null
  )
  const modeConflict = sessions.find(
    item =>
      ["chat-v1", "terminal-v1"].includes(item.harness_version) &&
      modeOf(item) !== mode &&
      ["Launching", "Running", "Stopping"].includes(item.status)
  )
  const canLaunch = chatAllowed && !readOnly && !modeConflict
  const request = useRef(0)
  const invalidate = useCallback(() => {
    request.current++
  }, [])
  const scope = useRef(directory)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      invalidate()
    }
  }, [invalidate])

  const refresh = useCallback(async () => {
    const version = ++request.current
    if (!chatAllowed || readOnly) {
      setSessions([])
      setError("")
      return
    }
    try {
      const items = await listSessions(api, project, directory)
      if (version === request.current && mounted.current) {
        setSessions(
          items.sort((a, b) => b.created_at.localeCompare(a.created_at))
        )
      }
    } catch (error) {
      if (version === request.current && mounted.current)
        setError(errorMessage(error))
    }
  }, [api, project, directory, chatAllowed, readOnly])

  useEffect(() => {
    scope.current = directory
    queueMicrotask(() => {
      if (mounted.current) void refresh()
    })
    const timer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 5000)
    return () => {
      clearInterval(timer)
      invalidate()
    }
  }, [directory, refresh, invalidate])

  const open = useCallback(
    async (item: Session) => {
      if (busy) return
      const selectedScope = directory
      setBusy(true)
      setError("")
      try {
        let current = await getSession(api, item.id)
        if (
          !readOnly &&
          current.status === "Stopped" &&
          current.harness_version === "chat-v1"
        )
          current = await lifecycle(api, current, "resume")
        if (mounted.current && scope.current === selectedScope) {
          setMode(modeOf(current))
          setSession(current)
          onVisible(true)
        }
        await refresh()
        await onSessionsChanged()
      } catch (error) {
        if (mounted.current) setError(errorMessage(error))
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [api, busy, directory, readOnly, onVisible, refresh, onSessionsChanged]
  )

  const consumedRequest = useRef<typeof requestedSession>(undefined)
  useEffect(() => {
    if (
      !requestedSession ||
      requestedSession === consumedRequest.current ||
      busy ||
      requestedSession.session.scope !== directory
    )
      return
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      consumedRequest.current = requestedSession
      void open(requestedSession.session)
    })
    return () => {
      cancelled = true
    }
  }, [requestedSession, directory, busy, open])

  const start = useCallback(
    async (
      agent: Agent,
      showChat = true,
      propagateError = false,
      selectedMode = mode,
      ownAccount = false
    ) => {
      if (busy) return
      const selectedScope = directory
      setBusy(true)
      setError("")
      try {
        const current = await listSessions(api, project, directory)
        const running = current.find(
          item =>
            item.status === "Running" &&
            item.agent_type === agent &&
            (!ownAccount || item.can_manage_account === true) &&
            modeOf(item) === selectedMode
        )
        const next =
          running ||
          (await launchSession(api, project, directory, agent, selectedMode))
        if (mounted.current && scope.current === selectedScope) {
          setSession(next)
          if (showChat) setMode(selectedMode)
          if (showChat) onVisible(true)
        }
        await refresh()
        await onSessionsChanged()
        return next
      } catch (error) {
        if (mounted.current) setError(errorMessage(error))
        if (propagateError) throw error
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [api, busy, directory, onVisible, project, refresh, onSessionsChanged, mode]
  )

  const active =
    !readOnly && session?.scope === directory && modeOf(session) === mode
      ? session
      : undefined
  return (
    <>
      {sidebar &&
        createPortal(
          <section className="ocean-agent-sidebar">
            <div className="ocean-agent-heading">
              <h2>Агенты</h2>
              <span title={directory || "/"}>
                {directory || "Корень проекта"}
              </span>
            </div>
            {chatAllowed && (
              <SessionModeSwitch
                mode={mode}
                onChange={setMode}
                disabled={busy}
              />
            )}
            {modeConflict && (
              <p className="ocean-settings-hint">
                В директории уже работает{" "}
                {modeOf(modeConflict) === "chat" ? "чат" : "терминал"}.
                Переключите вид, чтобы открыть его. Для нового режима завершите
                текущую сессию.
              </p>
            )}
            {chatAllowed && !readOnly && (
              <div className="ocean-agent-buttons">
                {(Object.keys(agents) as Agent[]).map(agent => (
                  <div key={agent}>
                    <button
                      disabled={busy || Boolean(modeConflict)}
                      onClick={() => void start(agent)}
                    >
                      <AgentIcon agent={agent} />
                      {agents[agent]}
                    </button>
                    <button
                      aria-label={"Настройки " + agents[agent]}
                      onClick={() => setSettings(agent)}
                    >
                      <Settings size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <h3>Сессии этой директории</h3>
            {chatAllowed && readOnly && (
              <p className="ocean-session-note">
                Выберите папку с правами редактора для работы с агентами.
              </p>
            )}
            {!chatAllowed && (
              <p className="ocean-session-note">
                Для работы с агентами нужны права редактора проекта или папки.
              </p>
            )}
            <div className="ocean-session-list">
              {sessions
                .filter(
                  item =>
                    ["chat-v1", "terminal-v1"].includes(item.harness_version) &&
                    modeOf(item) === mode
                )
                .map(item => (
                  <button
                    key={item.id}
                    disabled={
                      busy ||
                      !chatAllowed ||
                      ![
                        "Running",
                        "Stopped",
                        "Exited",
                        "RecoveryRequired"
                      ].includes(item.status)
                    }
                    data-active={active?.id === item.id}
                    onClick={() => void open(item)}
                  >
                    <strong>
                      <AgentIcon agent={item.agent_type} />
                      {item.title}
                    </strong>
                    <span>
                      {agents[item.agent_type]} ·{" "}
                      {(
                        {
                          Running: "Работает",
                          Stopped: "Завершена",
                          Exited: "Агент завершился",
                          RecoveryRequired: "Требует проверки"
                        } as Record<string, string>
                      )[item.status] || item.status}
                    </span>
                  </button>
                ))}
              {!sessions.some(
                item =>
                  ["chat-v1", "terminal-v1"].includes(item.harness_version) &&
                  modeOf(item) === mode
              ) && (
                <p>
                  {mode === "chat"
                    ? "Здесь ещё нет чатов"
                    : "Здесь ещё нет терминальных сессий"}
                </p>
              )}
            </div>
            {busy && <p role="status">Подготавливаем сессию…</p>}
            {error && (
              <p role="alert" className="ocean-error">
                {error}
              </p>
            )}
          </section>,
          sidebar
        )}
      {chatAllowed && visible && (
        <aside className="ocean-chat-panel" aria-label="Чат агента">
          <SessionModeSwitch mode={mode} onChange={setMode} disabled={busy} />
          <header>
            <strong>
              {active && <AgentIcon agent={active.agent_type} />}
              {active
                ? agents[active.agent_type]
                : mode === "chat"
                  ? "Чат проекта"
                  : "Терминал проекта"}
            </strong>
            <div
              className="ocean-session-header-actions"
              ref={setHeaderActions}
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Закрыть чат"
              title="Закрыть панель. Сессия продолжит работать"
              onClick={() => onVisible(false)}
            >
              <X size={17} />
            </Button>
          </header>
          {active && mode === "terminal" ? (
            <TerminalConsole
              key={active.id + ":" + active.epoch}
              api={api}
              session={active}
              headerActions={headerActions}
              onFiles={onFiles}
              onSession={value => {
                setSession(value)
                void refresh()
                void onSessionsChanged()
              }}
            />
          ) : active ? (
            <Conversation
              key={active.id + ":" + active.epoch}
              api={api}
              userId={userId}
              session={active}
              readOnly={readOnly}
              onFiles={onFiles}
              onSession={value => {
                setSession(value)
                void refresh()
                void onSessionsChanged()
              }}
              headerActions={headerActions}
            />
          ) : (
            <div className="ocean-empty">
              <MessageSquare size={30} />
              <h2>{readOnly ? "Выберите сессию" : "Выберите агента"}</h2>
              <p>
                {readOnly
                  ? "Откройте сессию из истории папки."
                  : mode === "chat"
                    ? "Запустите чат в выбранной папке или откройте сессию из истории."
                    : "Запустите новую терминальную сессию в выбранной директории или откройте работающую из истории."}
              </p>
              {canLaunch && (
                <AgentChoices
                  busy={busy}
                  onStart={async agent => {
                    await start(agent)
                  }}
                />
              )}
            </div>
          )}
        </aside>
      )}
      {!readOnly && settings && (
        <AgentSettings
          key={settings}
          api={api}
          agent={settings}
          accountSession={availableSessions.find(
            item =>
              item.agent_type === settings &&
              item.can_manage_account === true &&
              item.harness_version === "chat-v1" &&
              item.status === "Running"
          )}
          startSession={async agent => {
            const items = await listProjectSessions(api, project)
            const running = items.find(
              item =>
                item.agent_type === agent &&
                item.can_manage_account === true &&
                item.harness_version === "chat-v1" &&
                item.status === "Running"
            )
            return running || start(agent, false, true, "chat", true)
          }}
          close={() => setSettings(undefined)}
        />
      )}
    </>
  )
}
