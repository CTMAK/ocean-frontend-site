import { type OceanApi } from "./api"
import { type ProjectRole, type ResourceScope } from "./projects"

export type MemberRole = Exclude<ProjectRole, "owner">
export const roleNames: Record<ProjectRole, string> = {
  owner: "Владелец",
  editor: "Редактор",
  reader: "Читатель"
}

type Invite = ResourceScope & {
  id: string
  role: MemberRole
  expires_at: string
}
type Member = {
  id: string
  role: MemberRole
  joined_at: string
  username?: string
} & ResourceScope
const projectUrl = (id: string) => "/projects/" + encodeURIComponent(id)

export function listSharing(
  api: OceanApi,
  project: string,
  signal?: AbortSignal
) {
  const path = projectUrl(project)
  return Promise.all([
    api.all<Member>(path + "/members", {}, signal),
    api.all<Invite>(path + "/invites", {}, signal)
  ])
}

export const createInvite = (
  api: OceanApi,
  project: string,
  role: MemberRole,
  ttl_hours: number,
  key: string,
  scope: ResourceScope = { target_kind: "project", path: "" }
) =>
  api.request<Invite & { token: string }>(projectUrl(project) + "/invites", {
    method: "POST",
    key,
    body: { role, ttl_hours, ...scope }
  })

export const acceptInvite = (api: OceanApi, token: string, key: string) =>
  api.request<{ project_id: string; role: ProjectRole }>(
    "/project-invites/accept",
    {
      method: "POST",
      key,
      body: { token }
    }
  )

export const revokeInvite = (
  api: OceanApi,
  project: string,
  invite: string,
  key: string
) =>
  api.request<void>(
    projectUrl(project) + "/invites/" + encodeURIComponent(invite),
    { method: "DELETE", key }
  )

export const updateMember = (
  api: OceanApi,
  project: string,
  member: string,
  role: MemberRole | null,
  key: string
) =>
  api.request<void>(
    projectUrl(project) + "/members/" + encodeURIComponent(member),
    {
      method: role ? "PUT" : "DELETE",
      key,
      body: role ? { role } : undefined
    }
  )
