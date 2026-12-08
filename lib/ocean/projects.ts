import { ApiError, OceanApi } from "./api"
import { publishFile, type FileChange } from "./file-changes"

export type ProjectRole = "owner" | "editor" | "reader"
export type ResourceScope = {
  target_kind: "project" | "directory" | "file"
  path: string
}
export type ResourceAccess = {
  kind: ResourceScope["target_kind"]
  path: string
  role: ProjectRole
}

export type Project = {
  id: string
  name: string
  status: string
  quota_policy: string
  role?: ProjectRole
  access?: ResourceAccess[]
}
export type Entry = { name: string; path: string; kind: "file" | "directory" }
export type FileContent = { content: string; revision: string }

export function canUseAgents(project?: Project) {
  if (!project) return false
  if (!project.role || project.role === "owner") return true
  return (
    project.role === "editor" &&
    (!project.access ||
      project.access.some(
        grant => grant.role === "editor" && grant.kind !== "file"
      ))
  )
}

export function canEdit(project: Project, path: string, directory = false) {
  if (!project.role || project.role === "owner") return true
  if (!project.access) return project.role === "editor"
  return project.access.some(
    grant =>
      grant.role === "editor" &&
      (grant.kind === "project" ||
        (grant.kind === "directory" &&
          (path === grant.path || path.startsWith(grant.path + "/"))) ||
        (!directory && grant.kind === "file" && path === grant.path))
  )
}

export function sharedRoot(project: Project) {
  if (
    !project.access ||
    project.access.some(grant => grant.kind === "project") ||
    project.access.length !== 1
  )
    return ""
  const grant = project.access[0]
  return grant.kind === "directory"
    ? grant.path
    : grant.path.split("/").slice(0, -1).join("/")
}

const projectPath = (id: string) => "/projects/" + encodeURIComponent(id)
const filesPath = (id: string) => projectPath(id) + "/files"
const queryPath = (path: string) => new URLSearchParams({ path }).toString()

export const listProjects = (api: OceanApi, signal?: AbortSignal) =>
  api.all<Project>("/projects", {}, signal)

export const getProject = (api: OceanApi, id: string, signal: AbortSignal) =>
  api.request<Project>(projectPath(id), { signal })

export const createProject = (api: OceanApi, name: string) =>
  api.mutate<{ project_id: string }>("POST", "/projects", {
    name,
    quota_policy: "test"
  })

export async function listDirectory(
  api: OceanApi,
  id: string,
  directory: string,
  signal?: AbortSignal,
  previous?: Entry[],
  refreshTypes = true
) {
  const endpoint = filesPath(id)
  const { entries } = await api.request<{ entries: string[] }>(
    endpoint + "?" + queryPath(directory),
    { signal }
  )
  const known = new Map(previous?.map(entry => [entry.name, entry]))
  const children: Entry[] = []
  for (let offset = 0; offset < entries.length; offset += 8) {
    const batch = await Promise.all(
      entries.slice(offset, offset + 8).map(async name => {
        const path = directory ? directory + "/" + name : name
        if (!refreshTypes && known.has(name)) return known.get(name)!
        try {
          const stat = await api.request<{ type: Entry["kind"] }>(
            endpoint + "/stat?" + queryPath(path) + "&include_revision=false",
            { signal }
          )
          return { name, path, kind: stat.type }
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return null
          throw error
        }
      })
    )
    for (const entry of batch) if (entry) children.push(entry)
  }
  children.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)
  )
  return previous?.length === children.length &&
    children.every(
      (entry, index) =>
        entry.path === previous[index].path &&
        entry.kind === previous[index].kind
    )
    ? previous
    : children
}

export const readFile = (
  api: OceanApi,
  id: string,
  path: string,
  signal?: AbortSignal
) =>
  api.request<FileContent>(filesPath(id) + "/content?" + queryPath(path), {
    signal
  })

export const fileRevision = (
  api: OceanApi,
  id: string,
  path: string,
  signal?: AbortSignal
) =>
  api.request<{ revision: string | null }>(
    filesPath(id) + "/stat?" + queryPath(path),
    { signal }
  )

export const writeFile = async (
  api: OceanApi,
  id: string,
  path: string,
  content: string,
  revision: string | null,
  source: FileChange["source"] = "frontend"
) => {
  const result = await api.mutate<{ revision: string }>(
    "PUT",
    filesPath(id) + "/content?" + queryPath(path),
    {
      content,
      expected_revision: revision
    }
  )
  publishFile(api, {
    project: id,
    path,
    content,
    revision: result.revision,
    source
  })
  return result
}

export const createDirectory = (api: OceanApi, id: string, path: string) =>
  api.mutate("POST", projectPath(id) + "/directories", { path })

export const renameEntry = (
  api: OceanApi,
  id: string,
  path: string,
  target: string
) =>
  api.mutate("POST", filesPath(id) + "/rename", {
    path,
    target,
    expected_target_revision: null
  })

export const deleteEntry = (
  api: OceanApi,
  id: string,
  path: string,
  revision: string | null
) => {
  const query = new URLSearchParams({ path })
  if (revision) query.set("expected_revision", revision)
  return api.mutate("DELETE", filesPath(id) + "?" + query)
}

export function fileBytes(content: string) {
  return Uint8Array.from(atob(content), char => char.charCodeAt(0))
}

export function base64Text(value: string) {
  return base64Bytes(new TextEncoder().encode(value))
}

export function base64Bytes(bytes: Uint8Array) {
  if (bytes.length > 16 * 1024 * 1024)
    throw new Error("Максимальный размер файла — 16 МБ")
  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)))
  }
  return btoa(chunks.join(""))
}

export type ManifestEntry = {
  path: string
  kind: "file" | "directory"
  size: number
  version: string
}
export type FileManifest = { cursor: number; entries: ManifestEntry[] }
export type StorageChange = {
  seq: number
  action:
    | "write"
    | "mkdir"
    | "remove"
    | "rename"
    | "chmod"
    | "utimens"
    | "reset"
  path?: string
  target?: string
  revision?: string
  version?: string
  kind?: "file" | "directory"
  size?: number
}
export type FileChanges = {
  cursor: number
  head: number
  has_more: boolean
  reset: boolean
  changes: StorageChange[]
}
export const fileManifest = (api: OceanApi, id: string, signal?: AbortSignal) =>
  api.request<FileManifest>(filesPath(id) + "/manifest", { signal })
export const fileChanges = (
  api: OceanApi,
  id: string,
  after: number,
  signal?: AbortSignal
) =>
  api.request<FileChanges>(
    filesPath(id) +
      "/changes?" +
      new URLSearchParams({ after: String(after), limit: "1000" }),
    { signal }
  )
