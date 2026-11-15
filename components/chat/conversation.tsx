"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Paperclip, Send, Settings, Square, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import { base64Bytes } from "@/lib/ocean/projects"
import { chatItems, type Attachment } from "@/lib/ocean/chat"
import {
  agents,
  lifecycle,
  sessionUrl,
  type Session
} from "@/lib/ocean/sessions"
import { useChat } from "./use-chat"
import { QuestionCard } from "./question-card"

type Draft = { id: string; file: File; uploaded: boolean }
const allowedMedia = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/markdown"
]

export function Conversation({
  api,
  session,
  readOnly,
  onFiles,
  onSession,
  onSettings
}: {
  api: OceanApi
  session: Session
  readOnly: boolean
  onFiles: () => void
  onSession: (session: Session) => void
  onSettings: () => void
}) {
  const {
    events,
    state,
    ready,
    connection,
    error: connectionError
  } = useChat(api, session)
  const [text, setText] = useState("")
  const [draft, setDraft] = useState<Draft[]>([])
  const [model, setModel] = useState(
    () => sessionStorage.getItem("ocean-model/" + session.id) || ""
  )
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [code, setCode] = useState("")
  const [controlBusy, setControlBusy] = useState(false)
  const [acceptedTurn, setAcceptedTurn] = useState<string>()
  const pending = useRef<{ fingerprint: string; id: string }>(null)
  const controls = useRef(new Map<string, string>())
  const feed = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const input = useRef<HTMLInputElement>(null)
  const items = useMemo(() => chatItems(events), [events])
  const latestModels = events.findLast(event => event.kind === "models")?.data
  const currentModel =
    events.findLast(event => event.kind === "model")?.data.model ||
    latestModels?.current ||
    ""
  const catalog = latestModels?.items || []
  const auth = events.findLast(event => event.kind === "auth")?.data
  const activeTurn =
    state.turns[0]?.id ||
    (acceptedTurn &&
    !events.some(
      event => event.kind === "turn_completed" && event.turn_id === acceptedTurn
    )
      ? acceptedTurn
      : undefined)
  const live =
    state.status === "Running" && state.alive && state.agent_connected && ready
  const working = Boolean(activeTurn)
  const canSend = live && !working && !sending && !auth?.pending
  const completed = events.findLast(
    event => event.kind === "turn_completed"
  )?.sequence
  const onFilesRef = useRef(onFiles)
  useEffect(() => {
    onFilesRef.current = onFiles
  }, [onFiles])
  useEffect(() => {
    if (completed) onFilesRef.current()
  }, [completed])
  useEffect(() => {
    if (follow.current && feed.current)
      feed.current.scrollTop = feed.current.scrollHeight
  }, [items])

  async function control(
    action: string,
    extra: Record<string, unknown> = {},
    suppliedId?: string
  ) {
    const fingerprint = JSON.stringify([action, extra])
    const id =
      suppliedId || controls.current.get(fingerprint) || crypto.randomUUID()
    controls.current.set(fingerprint, id)
    const result = await api.request(sessionUrl(session.id) + "/chat/control", {
      method: "POST",
      body: { id, action, ...extra }
    })
    controls.current.delete(fingerprint)
    return result
  }

  async function account(action: string) {
    setControlBusy(true)
    setError("")
    try {
      await control(action, action === "auth_code" ? { code: code.trim() } : {})
      if (action === "auth_code") setCode("")
      if (action === "auth_cancel") setAuthOpen(false)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setControlBusy(false)
    }
  }

  function addFiles(files: FileList | File[]) {
    const added = Array.from(files)
    if (draft.length + added.length > 8) {
      setError("К сообщению можно прикрепить до 8 файлов")
      return
    }
    if (added.some(file => file.size === 0 || file.size > 8 * 1024 * 1024)) {
      setError("Размер вложения должен быть от 1 байта до 8 МБ")
      return
    }
    setDraft(previous => [
      ...previous,
      ...added.map(file => ({ file, id: crypto.randomUUID(), uploaded: false }))
    ])
    setError("")
  }

  async function send() {
    if (!canSend || (!text.trim() && !draft.length)) return
    setSending(true)
    setError("")
    try {
      if (new TextEncoder().encode(text).length > 65536)
        throw new Error("Сообщение должно быть меньше 64 КБ")
      for (const attachment of draft) {
        if (attachment.uploaded) continue
        await api.request(
          sessionUrl(session.id) + "/chat/attachments/" + attachment.id,
          {
            method: "PUT",
            body: {
              filename: attachment.file.name,
              media_type: allowedMedia.includes(attachment.file.type)
                ? attachment.file.type
                : "application/octet-stream",
              content: base64Bytes(
                new Uint8Array(await attachment.file.arrayBuffer())
              )
            }
          }
        )
        setDraft(previous =>
          previous.map(item =>
            item.id === attachment.id ? { ...item, uploaded: true } : item
          )
        )
      }
      const body = {
        text,
        attachments: draft.map(item => item.id),
        ...(model ? { model } : {})
      }
      const fingerprint = JSON.stringify(body)
      if (pending.current?.fingerprint !== fingerprint)
        pending.current = { fingerprint, id: crypto.randomUUID() }
      await api.request(
        sessionUrl(session.id) + "/chat/messages/" + pending.current.id,
        { method: "PUT", body }
      )
      setAcceptedTurn(pending.current.id)
      pending.current = null
      setText("")
      setDraft([])
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSending(false)
    }
  }

  async function download(attachment: Attachment) {
    try {
      const blob = await api.request<Blob>(
        sessionUrl(session.id) + "/chat/attachments/" + attachment.id,
        { binary: true }
      )
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = attachment.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setError(errorMessage(error))
    }
  }

  const authLink = auth?.url?.startsWith("https://") ? auth.url : undefined
  return (
    <>
      <div className="ocean-chat-meta">
        <span>{session.scope || "Корень проекта"}</span>
        <small>
          {state.status !== "Running"
            ? "История сессии"
            : working
              ? "Агент работает…"
              : live
                ? "Готов к сообщению"
                : connection}
        </small>
        {currentModel && <small>Модель ответа · {currentModel}</small>}
      </div>
      {!readOnly && (
        <div className="ocean-chat-tools">
          <Button size="sm" variant="ghost" onClick={onSettings}>
            <Settings size={14} /> Конфиг
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={state.status !== "Running" || working}
            onClick={() => setAuthOpen(value => !value)}
          >
            <UserRound size={14} /> Аккаунт агента
          </Button>
          {["Running", "Exited", "RecoveryRequired"].includes(state.status) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={stopping}
              onClick={async () => {
                if (!confirm("Завершить сессию агента? История сохранится."))
                  return
                setStopping(true)
                setError("")
                try {
                  const next = await lifecycle(api, session, "stop")
                  onSession(next)
                  onFilesRef.current()
                } catch (error) {
                  setError(errorMessage(error))
                } finally {
                  setStopping(false)
                }
              }}
            >
              {stopping ? "Завершаем…" : "Завершить сессию"}
            </Button>
          )}
        </div>
      )}
      {!readOnly && authOpen && (
        <section className="ocean-agent-auth">
          <p>
            Вход в {session.agent_type === "claude" ? "Claude" : "ChatGPT"} для{" "}
            {agents[session.agent_type]}
          </p>
          {auth?.logged_in && <p role="status">Аккаунт подключён</p>}
          {auth?.instructions && <p>{auth.instructions}</p>}
          {authLink && (
            <a href={authLink} target="_blank" rel="noopener noreferrer">
              Открыть страницу входа ↗
            </a>
          )}
          {auth?.user_code && <code>{auth.user_code}</code>}
          {auth?.error && (
            <p role="alert" className="ocean-error">
              {auth.error}
            </p>
          )}
          {auth?.requires_code && (
            <form
              onSubmit={event => {
                event.preventDefault()
                void account("auth_code")
              }}
            >
              <label>
                Код входа
                <input
                  value={code}
                  type="password"
                  maxLength={2048}
                  onChange={event => setCode(event.target.value)}
                />
              </label>
              <Button size="sm" disabled={controlBusy || !code.trim()}>
                Подтвердить код
              </Button>
            </form>
          )}
          <Button
            size="sm"
            disabled={controlBusy || !state.agent_connected || working}
            onClick={() => void account("auth_start")}
          >
            Начать вход
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={controlBusy}
            onClick={() => void account("auth_cancel")}
          >
            Отмена входа
          </Button>
        </section>
      )}
      <div
        className="ocean-chat-feed"
        ref={feed}
        onScroll={() => {
          const node = feed.current
          if (node)
            follow.current =
              node.scrollHeight - node.scrollTop - node.clientHeight < 120
        }}
      >
        {!items.length && (
          <p className="ocean-chat-hint">
            Опишите задачу. Агент работает с файлами выбранной папки.
          </p>
        )}
        {items.map(item =>
          item.kind === "question" ? (
            <QuestionCard
              key={item.key}
              item={item}
              disabled={readOnly || !live}
              answer={async (request_id, answers, command) => {
                await control("answer", { request_id, answers }, command)
              }}
            />
          ) : item.kind === "tool" ? (
            <details className="ocean-chat-tool" key={item.key}>
              <summary>
                {item.data.title || item.data.name || "Действие агента"}
                {item.data.status && " · " + item.data.status}
              </summary>
              <pre>{item.text}</pre>
            </details>
          ) : (
            <article
              key={item.key}
              className={"ocean-chat-message " + item.kind}
            >
              <strong>
                {item.kind === "user"
                  ? "Вы"
                  : item.kind === "assistant"
                    ? agents[session.agent_type]
                    : "Событие"}
                {item.model && <small> · {item.model}</small>}
              </strong>
              <div className="ocean-chat-text">
                {item.text || item.data.code}
              </div>
              {item.data.attachments?.map(attachment => (
                <button
                  className="ocean-attachment"
                  key={attachment.id}
                  onClick={() => void download(attachment)}
                >
                  <Paperclip size={13} />
                  {attachment.filename}
                </button>
              ))}
            </article>
          )
        )}
      </div>
      {(error || connectionError) && (
        <p className="ocean-error ocean-chat-error" role="alert">
          {error || connectionError}
        </p>
      )}
      {!readOnly && (
        <form
          className="ocean-compose"
          onSubmit={event => {
            event.preventDefault()
            void send()
          }}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault()
            if (canSend) addFiles(event.dataTransfer.files)
          }}
        >
          <label className="ocean-model-label">
            Модель
            <select
              aria-label="Модель"
              value={model}
              disabled={!canSend}
              onChange={event => {
                setModel(event.target.value)
                sessionStorage.setItem(
                  "ocean-model/" + session.id,
                  event.target.value
                )
              }}
            >
              <option value="">Текущая модель агента</option>
              {model && !catalog.some(item => item.id === model) && (
                <option value={model}>{model}</option>
              )}
              {catalog.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name || item.id}
                </option>
              ))}
            </select>
          </label>
          <textarea
            aria-label="Сообщение агенту"
            placeholder={
              ready ? "Что нужно сделать?" : "Ожидаем готовности агента…"
            }
            value={text}
            disabled={sending || state.status !== "Running"}
            onChange={event => setText(event.target.value)}
            onPaste={event => {
              if (event.clipboardData.files.length && canSend) {
                event.preventDefault()
                addFiles(event.clipboardData.files)
              }
            }}
            onKeyDown={event => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault()
                void send()
              }
            }}
          />
          {draft.map(item => (
            <div key={item.id} className="ocean-draft-file">
              <span>{item.file.name}</span>
              <button
                type="button"
                disabled={sending}
                aria-label={"Убрать " + item.file.name}
                onClick={() =>
                  setDraft(previous =>
                    previous.filter(value => value.id !== item.id)
                  )
                }
              >
                ×
              </button>
            </div>
          ))}
          <div className="ocean-compose-actions">
            <input
              ref={input}
              hidden
              type="file"
              multiple
              onChange={event => {
                if (event.target.files) addFiles(event.target.files)
                event.target.value = ""
              }}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Прикрепить файлы"
              disabled={!canSend}
              onClick={() => input.current?.click()}
            >
              <Paperclip size={18} />
            </Button>
            {working ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={controlBusy}
                onClick={async () => {
                  setControlBusy(true)
                  setError("")
                  try {
                    await control("cancel", { turn_id: activeTurn })
                  } catch (error) {
                    setError(errorMessage(error))
                  } finally {
                    setControlBusy(false)
                  }
                }}
              >
                <Square size={13} /> Остановить ответ
              </Button>
            ) : (
              <Button
                className="ocean-primary"
                size="sm"
                disabled={!canSend || (!text.trim() && !draft.length)}
              >
                <Send size={15} />
                {sending ? "Отправляем…" : "Отправить"}
              </Button>
            )}
          </div>
        </form>
      )}
    </>
  )
}
