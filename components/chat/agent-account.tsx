"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import { agents, sessionUrl, type Session } from "@/lib/ocean/sessions"
import { useChat } from "./use-chat"

export function AgentAccount({
  api,
  session
}: {
  api: OceanApi
  session: Session
}) {
  const { events, state, ready, error: connectionError } = useChat(api, session)
  const auth = events.findLast(event => event.kind === "auth")?.data
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [dismissed, setDismissed] = useState(false)
  const requests = useRef(new Map<string, string>())
  const live =
    state.status === "Running" && state.alive && state.agent_connected && ready
  const working = state.turns.length > 0
  const link =
    !dismissed && auth?.url?.startsWith("https://") ? auth.url : undefined
  const authPending =
    !dismissed &&
    Boolean(auth?.pending || (link && !auth?.logged_in && !auth?.error))

  async function control(action: "auth_start" | "auth_cancel" | "auth_code") {
    setBusy(true)
    setError("")
    if (action === "auth_start") setDismissed(false)
    const body = {
      action,
      ...(action === "auth_code" ? { code: code.trim() } : {})
    }
    const fingerprint = JSON.stringify(body)
    const id = requests.current.get(fingerprint) || crypto.randomUUID()
    requests.current.set(fingerprint, id)
    try {
      await api.request(sessionUrl(session.id) + "/chat/control", {
        method: "POST",
        body: { id, ...body }
      })
      requests.current.delete(fingerprint)
      if (action === "auth_code") setCode("")
      if (action === "auth_cancel") {
        setDismissed(true)
        setCode("")
      }
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className="ocean-account-settings"
      aria-label={"Аккаунт " + agents[session.agent_type]}
    >
      <p className="ocean-settings-hint">
        Вход выполняется в сессии «{session.title}», директория:{" "}
        {session.scope || "корень проекта"}.
      </p>
      <p role="status">
        {auth?.logged_in
          ? "Аккаунт подключён"
          : authPending
            ? "Ожидаем завершения входа"
            : live
              ? "Можно войти в аккаунт агента"
              : "Подключаемся к агенту…"}
      </p>
      {working && (
        <p>Агент выполняет задачу. Дождитесь её завершения для входа.</p>
      )}
      {!dismissed && auth?.instructions && <p>{auth.instructions}</p>}
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="ocean-account-link"
        >
          Открыть страницу входа ↗
        </a>
      )}
      {!dismissed && auth?.user_code && (
        <div className="ocean-device-code">
          <span>Код устройства</span>
          <code>{auth.user_code}</code>
        </div>
      )}
      {!dismissed && auth?.requires_code && (
        <form
          onSubmit={event => {
            event.preventDefault()
            void control("auth_code")
          }}
        >
          <label htmlFor="agent-login-code">Код подтверждения</label>
          <input
            id="agent-login-code"
            type="password"
            value={code}
            maxLength={2048}
            autoComplete="off"
            disabled={busy}
            onChange={event => setCode(event.target.value)}
          />
          <Button size="sm" disabled={busy || !code.trim() || !live}>
            Подтвердить код
          </Button>
        </form>
      )}
      <div className="ocean-settings-actions">
        <Button
          size="sm"
          className="ocean-primary"
          disabled={busy || !live || working || authPending}
          onClick={() => void control("auth_start")}
        >
          Начать вход
        </Button>
        {authPending && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !live}
            onClick={() => void control("auth_cancel")}
          >
            Отменить вход
          </Button>
        )}
      </div>
      {(error || connectionError || auth?.error) && (
        <p role="alert" className="ocean-error">
          {error || connectionError || auth?.error}
        </p>
      )}
      {state.status !== "Running" && (
        <p>
          Сессия завершена. Откройте работающую сессию этого агента для входа.
        </p>
      )}
    </section>
  )
}
