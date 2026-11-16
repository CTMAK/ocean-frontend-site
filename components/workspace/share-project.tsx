"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ChoiceMenu } from "@/components/ui/choice-menu"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import {
  createInvite,
  listSharing,
  revokeInvite,
  roleNames,
  updateMember,
  type MemberRole
} from "@/lib/ocean/sharing"

const date = new Intl.DateTimeFormat("ru", {
  dateStyle: "medium",
  timeStyle: "short"
})
const roleOptions = [
  { value: "reader", label: "Читатель" },
  { value: "editor", label: "Редактор" }
]

export function ShareProject({
  api,
  project,
  close
}: {
  api: OceanApi
  project: { id: string; name: string }
  close: () => void
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof listSharing>>>()
  const [role, setRole] = useState<MemberRole>("reader")
  const [ttl, setTtl] = useState(24)
  const [link, setLink] = useState("")
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [reload, setReload] = useState(0)
  const keys = useRef(new Map<string, string>())

  useEffect(() => {
    const controller = new AbortController()
    listSharing(api, project.id, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch(error => {
        if (!controller.signal.aborted) setError(errorMessage(error))
      })
    return () => controller.abort()
  }, [api, project.id, reload])

  async function change(
    fingerprint: string,
    operation: (key: string) => Promise<void>
  ) {
    const key = keys.current.get(fingerprint) || crypto.randomUUID()
    keys.current.set(fingerprint, key)
    setBusy(true)
    setError("")
    try {
      await operation(key)
      keys.current.delete(fingerprint)
      setReload(value => value + 1)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent className="ocean-sharing-dialog">
        <DialogHeader>
          <DialogTitle>Доступ к проекту</DialogTitle>
          <DialogDescription>
            {project.name}. Ссылку можно использовать один раз. Читатель
            просматривает файлы, редактор может их менять и запускать сессии.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={event => {
            event.preventDefault()
            void change("create:" + role + ":" + ttl, async key => {
              const invite = await createInvite(api, project.id, role, ttl, key)
              const url = new URL("/documents", location.origin)
              url.hash = new URLSearchParams({
                invite: invite.token
              }).toString()
              setLink(url.toString())
              setCopied(false)
            })
          }}
          className="ocean-sharing-form"
        >
          <label>
            Роль
            <ChoiceMenu
              label="Роль приглашения"
              value={role}
              onChange={value => setRole(value as MemberRole)}
              disabled={busy}
              options={roleOptions}
            />
          </label>
          <label>
            Срок
            <ChoiceMenu
              label="Срок приглашения"
              value={String(ttl)}
              onChange={value => setTtl(Number(value))}
              disabled={busy}
              options={[
                { value: "24", label: "1 день" },
                { value: "72", label: "3 дня" },
                { value: "168", label: "7 дней" }
              ]}
            />
          </label>
          <Button type="submit" disabled={busy || !data}>
            Создать ссылку
          </Button>
        </form>
        {link && (
          <div className="ocean-share-link">
            <Input
              aria-label="Ссылка приглашения"
              readOnly
              value={link}
              onFocus={event => event.target.select()}
            />
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link)
                  setCopied(true)
                } catch {
                  setError("Выделите ссылку и скопируйте её вручную.")
                }
              }}
            >
              {copied ? "Скопировано" : "Копировать"}
            </Button>
          </div>
        )}
        {!data && !error && <p role="status">Загружаем список доступа…</p>}
        {data && (
          <>
            <section>
              <h3>Участники</h3>
              {data[0].length === 0 && <p>Участников пока нет</p>}
              {data[0].map(member => (
                <div className="ocean-sharing-row" key={member.id}>
                  <span>
                    {member.username || member.id}
                    <small>С {date.format(new Date(member.joined_at))}</small>
                  </span>
                  <ChoiceMenu
                    label={"Роль участника " + (member.username || member.id)}
                    value={member.role}
                    disabled={busy}
                    onChange={value => {
                      const next = value as MemberRole
                      void change("role:" + member.id + ":" + next, key =>
                        updateMember(api, project.id, member.id, next, key)
                      )
                    }}
                    options={roleOptions}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Закрыть участнику доступ к проекту?"))
                        void change("member:" + member.id, key =>
                          updateMember(api, project.id, member.id, null, key)
                        )
                    }}
                  >
                    Удалить
                  </Button>
                </div>
              ))}
            </section>
            <section>
              <h3>Активные приглашения</h3>
              {data[1].length === 0 && <p>Активных приглашений нет</p>}
              {data[1].map(invite => (
                <div className="ocean-sharing-row" key={invite.id}>
                  <span>
                    {roleNames[invite.role]}
                    <small>До {date.format(new Date(invite.expires_at))}</small>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void change("invite:" + invite.id, async key => {
                        await revokeInvite(api, project.id, invite.id, key)
                        setLink(previous =>
                          previous.includes(invite.id) ? "" : previous
                        )
                      })
                    }
                  >
                    Отозвать
                  </Button>
                </div>
              ))}
            </section>
          </>
        )}
        {error && (
          <div role="alert" className="ocean-error">
            {error}{" "}
            {!data && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setError("")
                  setReload(value => value + 1)
                }}
              >
                Повторить
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
