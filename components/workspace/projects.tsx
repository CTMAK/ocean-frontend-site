"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
  FolderPlus,
  LogOut,
  MessageSquare,
  Plus,
  Share2,
  ChevronDown,
  ChevronLeft,
  Home
} from "lucide-react"
import { ModeToggle } from "@/components/mode-toggle"
import { Button } from "@/components/ui/button"
import { ChoiceMenu } from "@/components/ui/choice-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { ApiError, errorMessage, type OceanApi } from "@/lib/ocean/api"
import { type OceanUser } from "@/lib/ocean/auth"
import {
  createProject,
  getProject,
  listProjects,
  canUseAgents,
  type Project
} from "@/lib/ocean/projects"
import { ActionDialog, type Action } from "./action-dialog"
import { ProjectFiles } from "./project-files"
import { ShareProject } from "./share-project"
import { acceptInvite, roleNames } from "@/lib/ocean/sharing"
import { clearUserDrafts } from "@/lib/ocean/drafts"

export function Projects({
  account,
  onLogout
}: {
  account: { api: OceanApi; user: OceanUser }
  onLogout: () => Promise<void>
}) {
  const { api, user } = account
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [selected, setSelected] = useState("")
  const [error, setError] = useState("")
  const [action, setAction] = useState<Action>()
  const [sidebar, setSidebar] = useState(true)
  const [chat, setChat] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [invitation, setInvitation] = useState<{ token: string; key: string }>()
  const project = projects?.find(item => item.id === selected) ?? projects?.[0]
  const sharedProjectId =
    project?.role && project.role !== "owner" ? project.id : undefined

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const result = await listProjects(api, signal)
        setProjects(result.sort((a, b) => a.name.localeCompare(b.name)))
        setError("")
      } catch (error) {
        if (!signal?.aborted) setError(errorMessage(error))
      }
    },
    [api]
  )

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) void reload(controller.signal)
    })
    return () => controller.abort()
  }, [reload])

  useEffect(() => {
    if (!sharedProjectId) return

    const controller = new AbortController()
    let checking = false
    const refreshAccess = async () => {
      if (document.hidden || checking || controller.signal.aborted) return
      checking = true
      try {
        const updated = await getProject(
          api,
          sharedProjectId,
          controller.signal
        )
        if (
          controller.signal.aborted ||
          updated.id !== sharedProjectId ||
          !updated.role
        )
          return
        setProjects(current => {
          if (!current) return current
          const existing = current.find(item => item.id === updated.id)
          if (
            !existing ||
            (existing.role === updated.role &&
              JSON.stringify(existing.access) ===
                JSON.stringify(updated.access))
          )
            return current
          return current.map(item =>
            item.id === updated.id
              ? { ...item, role: updated.role, access: updated.access }
              : item
          )
        })
      } catch (error) {
        if (
          !controller.signal.aborted &&
          error instanceof ApiError &&
          error.status === 404
        ) {
          setProjects(
            current =>
              current?.filter(item => item.id !== sharedProjectId) ?? null
          )
        }
      } finally {
        checking = false
      }
    }
    void refreshAccess()
    const timer = window.setInterval(() => void refreshAccess(), 1000)
    document.addEventListener("visibilitychange", refreshAccess)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refreshAccess)
    }
  }, [api, sharedProjectId])

  useEffect(() => {
    function readInvite() {
      const token = new URLSearchParams(location.hash.slice(1)).get("invite")
      if (token) {
        const key = crypto.randomUUID()
        setInvitation(current =>
          current?.token === token ? current : { token, key }
        )
      }
    }
    queueMicrotask(readInvite)
    window.addEventListener("hashchange", readInvite)
    return () => window.removeEventListener("hashchange", readInvite)
  }, [])

  function closeInvite() {
    const url = new URL(location.href)
    url.hash = ""
    history.replaceState(history.state, "", url)
    setInvitation(undefined)
  }

  function mayLeave() {
    return (
      !blocked &&
      (!dirty ||
        window.confirm(
          "В файле есть несохранённые правки. Продолжить без сохранения?"
        ))
    )
  }

  function newProject() {
    if (!mayLeave()) return
    setAction({
      title: "Новый проект",
      label: "Создать проект",
      prompt: "Ocean создаст пустой проект с собственной папкой.",
      field: "Название проекта",
      maxLength: 200,
      run: async name => {
        const created = await createProject(api, name)
        setSelected(created.project_id)
        await reload()
      }
    })
  }

  const chatAllowed = canUseAgents(project)
  const navigation = (
    <div className="ocean-navigation">
      <div className="ocean-navigation-account">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="ocean-account-menu"
              aria-label="Меню аккаунта"
            >
              <span className="ocean-avatar" aria-hidden="true">
                {user.username.slice(0, 1).toUpperCase()}
              </span>
              <span className="ocean-truncate">{user.username} · Ocean</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem asChild>
              <Link
                href="/"
                onClick={event => {
                  if (!mayLeave()) event.preventDefault()
                }}
              >
                <Home size={16} /> Главная Ocean
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={blocked}
              onSelect={() => {
                if (mayLeave())
                  void onLogout()
                    .then(() => clearUserDrafts(user.id))
                    .catch(error => setError(errorMessage(error)))
              }}
            >
              <LogOut size={16} /> Выйти из Ocean
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {project?.status === "Ready" && (
          <button
            className="ocean-rail-toggle"
            type="button"
            aria-label="Свернуть панель файлов"
            onClick={() => setSidebar(false)}
          >
            <ChevronLeft size={19} />
          </button>
        )}
      </div>
      <div className="ocean-project-bar">
        <label htmlFor="ocean-project">Проект</label>
        <ChoiceMenu
          id="ocean-project"
          label="Проект"
          value={project?.id ?? ""}
          disabled={!projects?.length || blocked}
          onChange={value => {
            if (mayLeave()) setSelected(value)
          }}
          placeholder={projects ? "Нет проектов" : "Загрузка…"}
          options={
            projects?.map(item => ({ value: item.id, label: item.name })) || []
          }
        />
        <button
          className="ocean-rail-toggle"
          type="button"
          disabled={blocked}
          title="Новый проект"
          aria-label="Новый проект"
          onClick={newProject}
        >
          <Plus size={17} />
        </button>
      </div>
      <ModeToggle sidebar />
    </div>
  )

  const headerActions = (
    <>
      {project?.role && project.role !== "owner" && (
        <span className="ocean-project-role">{roleNames[project.role]}</span>
      )}
      {project?.role === "owner" && (
        <Button size="sm" variant="ghost" onClick={() => setSharing(true)}>
          <Share2 size={15} /> Поделиться
        </Button>
      )}
      {chatAllowed && (
        <Button
          size="icon"
          variant="ghost"
          aria-label="Чат проекта"
          aria-pressed={chat}
          onClick={() => setChat(value => !value)}
        >
          <MessageSquare size={18} />
        </Button>
      )}
    </>
  )

  return (
    <div className="ocean-app ocean-workspace ocean-classic">
      {error && (
        <div className="ocean-workspace-error" role="alert">
          <span>{error}</span>
          <Button size="sm" variant="ghost" onClick={() => void reload()}>
            Обновить проекты
          </Button>
        </div>
      )}
      {project?.status !== "Ready" && (
        <div className="ocean-fallback-navigation">{navigation}</div>
      )}
      {project?.status === "Ready" && (
        <ProjectFiles
          key={project.id}
          api={api}
          userId={user.id}
          project={project}
          readOnly={project.role === "reader"}
          navigation={navigation}
          headerActions={headerActions}
          chatAllowed={chatAllowed}
          sidebar={sidebar}
          setSidebar={setSidebar}
          chat={chat}
          setChat={setChat}
          onDirty={setDirty}
          onBusy={setBlocked}
        />
      )}
      {project && project.status !== "Ready" && (
        <div className="ocean-empty">
          <h1>{project.name}</h1>
          <p>Проект пока недоступен ({project.status}).</p>
          <Button variant="outline" onClick={() => void reload()}>
            Обновить список
          </Button>
        </div>
      )}
      {projects?.length === 0 && (
        <div className="ocean-empty">
          <FolderPlus size={33} />
          <h1>Создайте первый проект</h1>
          <p>В проекте хранятся папки и файлы.</p>
          <Button className="ocean-primary" onClick={newProject}>
            Создать проект
          </Button>
        </div>
      )}
      {action && (
        <ActionDialog action={action} close={() => setAction(undefined)} />
      )}
      {sharing && project?.role === "owner" && (
        <ShareProject
          key={"sharing:" + project.id}
          api={api}
          project={project}
          close={() => setSharing(false)}
        />
      )}
      {invitation && (
        <ActionDialog
          key={invitation.key}
          close={closeInvite}
          action={{
            title: "Приглашение в проект",
            prompt: "После принятия общий проект появится в списке проектов.",
            label: "Принять приглашение",
            run: async () => {
              if (!mayLeave())
                throw new Error(
                  "Сохраните правки перед переходом в общий проект."
                )
              try {
                const result = await acceptInvite(
                  api,
                  invitation.token,
                  invitation.key
                )
                setSelected(result.project_id)
                await reload()
              } catch (error) {
                if (
                  error instanceof ApiError &&
                  error.status === 404 &&
                  error.problem.code !== "InvitationUnavailable"
                )
                  throw new Error(
                    "На этом сервере совместный доступ пока недоступен."
                  )
                throw error
              }
            }
          }}
        />
      )}
    </div>
  )
}
