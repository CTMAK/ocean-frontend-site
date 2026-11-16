import { AgentIcon } from "@/components/brand/agent-icon"
import { agents, modeOf, type Session } from "@/lib/ocean/sessions"

const states: Record<string, { label: string; tone: string }> = {
  Launching: { label: "сессия запускается", tone: "pending" },
  Running: { label: "сессия запущена", tone: "running" },
  Stopping: { label: "сессия останавливается", tone: "pending" },
  Exited: { label: "процесс завершился", tone: "error" },
  RecoveryRequired: { label: "требует проверки", tone: "error" }
}

export function FolderSessions({
  path,
  sessions,
  stale,
  onOpen
}: {
  path: string
  sessions: Session[]
  stale: boolean
  onOpen: (session: Session) => void
}) {
  const matches = sessions.filter(
    session =>
      session.scope === path &&
      ["chat-v1", "terminal-v1"].includes(session.harness_version) &&
      session.agent_type in agents &&
      states[session.status]
  )
  if (!matches.length) return null
  return (
    <span className="ocean-folder-sessions" aria-label="Сессии директории">
      {matches.map(session => {
        const state =
          stale || session.observation_fresh === false
            ? { label: "нет свежих данных о сессии", tone: "unknown" }
            : states[session.status]
        const label = `${agents[session.agent_type]} · ${modeOf(session) === "chat" ? "чат" : "терминал"} · ${state.label} · ${session.title}`
        return (
          <button
            key={session.id}
            type="button"
            className="ocean-session-badge"
            title={label}
            aria-label={label}
            data-session-id={session.id}
            data-state={state.tone}
            onClick={() => onOpen(session)}
          >
            <AgentIcon agent={session.agent_type} />
            <span className="ocean-session-dot" aria-hidden="true" />
          </button>
        )
      })}
    </span>
  )
}
