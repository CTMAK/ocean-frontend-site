type Problem = { code?: string; message?: string; trace_id?: string }
type Accepted = { operation_id: string }
type Operation<T> = {
  status: "Queued" | "Running" | "Succeeded" | "Failed" | "RecoveryRequired"
  result: T | null
  error?: Problem
  trace_id?: string
}
type Page<T> = { items: T[]; next_cursor: string | null }
type RequestOptions = {
  method?: string
  body?: unknown
  key?: string
  signal?: AbortSignal
  binary?: boolean
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem
  ) {
    super(problem.message || problem.code || `Ошибка Ocean (${status})`)
  }
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.problem.code === "RevisionConflict") {
    return "Файл изменился на сервере. Ваши правки остались в редакторе."
  }
  if (error instanceof ApiError && error.problem.code === "DirectoryLocked")
    return "Папка занята агентом. Остановите сессию перед изменением файлов."
  if (
    error instanceof ApiError &&
    error.problem.code === "SharedResourceLocked"
  )
    return "Сначала отзовите доступ и приглашения к этой папке или файлу, затем повторите переименование или удаление."
  return error instanceof Error ? error.message : "Не удалось выполнить запрос"
}

export class OceanApi {
  private readonly pending = new Map<string, { key: string; id?: string }>()

  constructor(
    private readonly token?: string,
    private readonly onUnauthorized?: () => void
  ) {}

  expire() {
    this.onUnauthorized?.()
  }

  chatSocket(id: string, after: number) {
    const url = new URL(
      "/ocean-api/sessions/" + encodeURIComponent(id) + "/chat",
      location.origin
    )
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:"
    const socket = new WebSocket(url)
    socket.addEventListener("open", () =>
      socket.send(JSON.stringify({ type: "auth", token: this.token, after }))
    )
    return socket
  }

  terminalSocket(id: string, offset: number) {
    const url = new URL(
      "/ocean-api/sessions/" + encodeURIComponent(id) + "/terminal",
      location.origin
    )
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:"
    const socket = new WebSocket(url)
    socket.addEventListener("open", () =>
      socket.send(JSON.stringify({ type: "auth", token: this.token, offset }))
    )
    return socket
  }

  async request<T>(
    path: string,
    { method = "GET", body, key, signal, binary }: RequestOptions = {}
  ): Promise<T> {
    const headers = new Headers()
    if (this.token) headers.set("Authorization", "Bearer " + this.token)
    if (key) headers.set("Idempotency-Key", key)
    if (body !== undefined) headers.set("Content-Type", "application/json")

    const timeout = AbortSignal.timeout(25_000)
    let response: Response
    try {
      response = await fetch("/ocean-api" + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        cache: "no-store",
        redirect: "error"
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new ApiError(0, { message: "Ocean недоступен. Повторите попытку." })
    }
    if (!response.ok) {
      if (response.status === 401) this.onUnauthorized?.()
      const problem: Problem = await response.json().catch(() => ({}))
      if (!problem.trace_id)
        problem.trace_id = response.headers.get("X-Trace-Id") || undefined
      throw new ApiError(response.status, problem)
    }
    if (response.status === 204) return undefined as T
    if (binary) return response.blob() as Promise<T>
    return response.json()
  }

  async all<T>(
    path: string,
    query: Record<string, string> = {},
    signal?: AbortSignal
  ) {
    const items: T[] = []
    const params = new URLSearchParams({ ...query, limit: "100" })
    while (true) {
      const page = await this.request<Page<T>>(path + "?" + params, { signal })
      items.push(...page.items)
      if (!page.next_cursor) return items
      params.set("cursor", page.next_cursor)
    }
  }

  async mutate<T>(method: string, path: string, body?: unknown): Promise<T> {
    const fingerprint = JSON.stringify([method, path, body])
    const operation = this.pending.get(fingerprint) ?? {
      key: crypto.randomUUID()
    }
    this.pending.set(fingerprint, operation)
    if (!operation.id) {
      try {
        const accepted = await this.request<Accepted>(path, {
          method,
          body,
          key: operation.key
        })
        operation.id = accepted.operation_id
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500
        ) {
          this.pending.delete(fingerprint)
        }
        throw error
      }
    }

    const deadline = Date.now() + 90_000
    while (Date.now() < deadline) {
      const state = await this.request<Operation<T>>(
        "/operations/" + encodeURIComponent(operation.id)
      )
      switch (state.status) {
        case "Succeeded":
          this.pending.delete(fingerprint)
          return state.result as T
        case "Failed":
          this.pending.delete(fingerprint)
          throw new ApiError(409, { trace_id: state.trace_id, ...state.error })
        case "RecoveryRequired":
          throw new ApiError(409, {
            code: "RecoveryRequired",
            message:
              "Ocean проверяет результат операции. Повторите проверку позже.",
            trace_id: state.trace_id
          })
      }
      await new Promise(resolve => setTimeout(resolve, 850))
    }
    throw new ApiError(0, {
      message:
        "Операция ещё выполняется. Повторите действие, чтобы проверить результат."
    })
  }
}
