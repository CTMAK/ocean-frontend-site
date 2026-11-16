import { OceanApi } from "./api"

export const agents = {
  codex: "Codex",
  claude: "Claude Code",
  opencode: "OpenCode"
} as const
export type Agent = keyof typeof agents
export type SessionMode = "chat" | "terminal"
export const modeOf = (session: Session): SessionMode =>
  session.harness_version === "terminal-v1" ? "terminal" : "chat"
export type Session = {
  id: string
  project_id: string
  title: string
  scope: string
  agent_type: Agent
  status: string
  harness_version: string
  epoch: number
  created_at: string
  observation_fresh?: boolean
  created_by?: string
  can_manage_account?: boolean
}
export type AgentConfig = {
  agent_type: Agent
  filename: string
  content: string
  revision: string | null
  configured: boolean
}
export const sessionUrl = (id: string) => "/sessions/" + encodeURIComponent(id)
export const getSession = (api: OceanApi, id: string) =>
  api.request<Session>(sessionUrl(id))
export const listSessions = (
  api: OceanApi,
  project: string,
  path: string,
  signal?: AbortSignal
) =>
  api.all<Session>(
    "/projects/" + encodeURIComponent(project) + "/sessions",
    { path },
    signal
  )

export const listProjectSessions = (
  api: OceanApi,
  project: string,
  signal?: AbortSignal
) =>
  api.all<Session>(
    "/projects/" + encodeURIComponent(project) + "/sessions",
    {},
    signal
  )

export async function launchSession(
  api: OceanApi,
  project: string,
  path: string,
  agent: Agent,
  mode: SessionMode = "chat"
) {
  const result = await api.mutate<{ session_id: string }>(
    "POST",
    "/projects/" + encodeURIComponent(project) + "/sessions",
    {
      path,
      title: Array.from(agents[agent] + " · " + (path || "Проект"))
        .slice(0, 200)
        .join(""),
      agent_type: agent,
      interface: mode
    }
  )
  return getSession(api, result.session_id)
}

export async function lifecycle(
  api: OceanApi,
  session: Session,
  action: "stop" | "resume"
) {
  await api.mutate("POST", sessionUrl(session.id) + "/" + action, {})
  return getSession(api, session.id)
}
