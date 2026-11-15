"use client"

import { type FormEvent, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, FolderOpen, FileText, CornerDownRight } from "lucide-react"
import { Logo } from "@/app/(marketing)/_components/logo"
import { ModeToggle } from "@/components/mode-toggle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { errorMessage, OceanApi } from "@/lib/ocean/api"
import {
  getAccount,
  register,
  registrationEnabled,
  signIn,
  signOut,
  storedToken,
  storeToken,
  type OceanUser
} from "@/lib/ocean/auth"
import { Projects } from "./projects"

type Account = { api: OceanApi; user: OceanUser }
type Access =
  | { status: "loading" | "guest" }
  | { status: "retry"; error: string }
  | { status: "ready"; account: Account }

export function OceanWorkspace() {
  const [access, setAccess] = useState<Access>({ status: "loading" })
  const [attempt, setAttempt] = useState(0)

  const client = useCallback(
    (token: string) =>
      new OceanApi(token, () => {
        if (storedToken() === token) {
          storeToken(null)
          setAccess({ status: "guest" })
        }
      }),
    []
  )

  useEffect(() => {
    let active = true
    async function restore() {
      const token = storedToken()
      if (!token) {
        setAccess({ status: "guest" })
        return
      }
      const api = client(token)
      try {
        const user = await getAccount(api)
        if (active) setAccess({ status: "ready", account: { api, user } })
      } catch (error) {
        if (active && storedToken() === token)
          setAccess({ status: "retry", error: errorMessage(error) })
      }
    }
    queueMicrotask(() => {
      if (active) void restore()
    })
    return () => {
      active = false
    }
  }, [attempt, client])

  if (access.status === "ready") {
    const { account } = access
    return (
      <Projects
        account={account}
        onLogout={async () => {
          await signOut(account.api)
          storeToken(null)
          setAccess({ status: "guest" })
        }}
      />
    )
  }

  return (
    <div className="ocean-app ocean-login">
      <header className="ocean-topbar">
        <Link href="/" aria-label="Ocean, главная">
          <Logo />
        </Link>
        <ModeToggle />
      </header>
      <main className="ocean-login-body">
        <section
          className="ocean-login-intro"
          aria-labelledby="login-intro-title"
        >
          <span className="ocean-overline">ТВОЁ РАБОЧЕЕ ПРОСТРАНСТВО</span>
          <h2 id="login-intro-title">
            Всё начинается
            <br />с одной <em>идеи.</em>
          </h2>
          <p>
            Продолжи проект с того места, где остановился. Файлы, материалы и
            заметки уже ждут тебя.
          </p>
          <div className="ocean-login-illustration" aria-hidden="true">
            <div className="ocean-folder-tile">
              <FolderOpen size={28} />
              <span>
                Мой проект<small>Место для следующей идеи</small>
              </span>
            </div>
            <div className="ocean-note-tile">
              <FileText size={20} />
              <span>план.md</span>
              <CornerDownRight size={18} />
            </div>
            <div className="ocean-note-lines">
              <i />
              <i />
              <i />
            </div>
          </div>
        </section>
        <section className="ocean-login-card">
          {access.status === "loading" && (
            <p role="status">Проверяем вход в Ocean…</p>
          )}
          {access.status === "retry" && (
            <>
              <h1>Подключение к Ocean</h1>
              <p role="alert">{access.error}</p>
              <Button
                onClick={() => {
                  setAccess({ status: "loading" })
                  setAttempt(value => value + 1)
                }}
              >
                Повторить
              </Button>
            </>
          )}
          {access.status === "guest" && (
            <Login
              onLogin={(token, user) => {
                storeToken(token)
                setAccess({
                  status: "ready",
                  account: { api: client(token), user }
                })
              }}
            />
          )}
        </section>
      </main>
    </div>
  )
}

function Login({
  onLogin
}: {
  onLogin: (token: string, user: OceanUser) => void
}) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [canRegister, setCanRegister] = useState(false)
  const [registering, setRegistering] = useState(false)
  const [registered, setRegistered] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    registrationEnabled(controller.signal)
      .then(enabled => {
        if (!controller.signal.aborted) setCanRegister(enabled)
      })
      .catch(() => {
        // Registration is optional. Login remains available if discovery fails.
      })
    return () => controller.abort()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const values = new FormData(event.currentTarget)
    const username = String(values.get("username")).trim()
    const password = String(values.get("password"))
    setError("")
    setRegistered(false)
    if (registering && password !== values.get("confirmation")) {
      setError("Пароли не совпадают.")
      return
    }
    setBusy(true)
    try {
      if (registering) {
        await register(username, password)
        setRegistered(true)
        setRegistering(false)
      } else {
        const { token, account } = await signIn(username, password)
        onLogin(token, account)
      }
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1>{registering ? "Создать аккаунт" : "Войти в Ocean"}</h1>
      <p>
        {registering
          ? "Укажите логин и пароль для входа в Ocean."
          : "Используйте логин и пароль своего аккаунта."}
      </p>
      {registered && (
        <p role="status">Аккаунт создан. Теперь войдите со своим паролем.</p>
      )}
      <form onSubmit={submit}>
        <label htmlFor="ocean-username">Логин</label>
        <Input
          id="ocean-username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          required
          disabled={busy}
        />
        <label htmlFor="ocean-password">Пароль</label>
        <Input
          key={registering ? "new-password" : "current-password"}
          id="ocean-password"
          name="password"
          type="password"
          autoComplete={registering ? "new-password" : "current-password"}
          required
          disabled={busy}
        />
        {registering && (
          <>
            <label htmlFor="ocean-confirmation">Повторите пароль</label>
            <Input
              id="ocean-confirmation"
              name="confirmation"
              type="password"
              autoComplete="new-password"
              required
              disabled={busy}
            />
          </>
        )}
        {error && (
          <p role="alert" className="ocean-error">
            {error}
          </p>
        )}
        <Button className="ocean-primary" disabled={busy}>
          {registering
            ? busy
              ? "Создаём…"
              : "Зарегистрироваться"
            : busy
              ? "Входим…"
              : "Войти"}{" "}
          <ArrowRight size={17} />
        </Button>
      </form>
      <div className="ocean-login-help">
        {canRegister ? (
          <Button
            type="button"
            variant="link"
            className="h-auto p-0"
            disabled={busy}
            onClick={() => {
              setError("")
              setRegistered(false)
              setRegistering(value => !value)
            }}
          >
            {registering ? "Вернуться ко входу" : "Создать аккаунт"}
          </Button>
        ) : (
          "Аккаунт выдаёт администратор Ocean."
        )}
      </div>
    </>
  )
}
