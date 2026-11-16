export type Question = {
  id?: string
  header?: string
  question?: string
  options?: { label: string; description?: string }[]
  multiSelect?: boolean
  multiple?: boolean
  isSecret?: boolean
  isOther?: boolean
  custom?: boolean
}
export type Attachment = { id: string; filename: string; media_type: string }
export type ChatEvent = {
  sequence: number
  kind: string
  turn_id?: string
  item_id?: string
  text?: string
  data: {
    epoch?: number
    model?: string
    id?: string
    current?: string
    items?: { id: string; name?: string }[]
    title?: string
    name?: string
    status?: string
    code?: string
    request_id?: string
    questions?: Question[]
    answers?: Record<string, string[]>
    attachments?: Attachment[]
    pending?: boolean
    logged_in?: boolean
    url?: string
    user_code?: string
    requires_code?: boolean
    instructions?: string
    error?: string
    actor_id?: string
    actor_name?: string | null
  }
}
export type ChatState = {
  status: string
  alive: boolean
  agent_connected: boolean
  turns: { id: string; status: string }[]
}
export type ChatItem = ChatEvent & {
  key: string
  model?: string
  closed?: boolean
}

export function chatItems(events: ChatEvent[]) {
  const result: ChatItem[] = []
  const indexed = new Map<string, ChatItem>()
  const models = new Map<string, string>()
  const questions = new Map<string, ChatItem>()
  for (const event of events) {
    const turn = event.turn_id || ""
    if (event.kind === "model" && event.data.model) {
      models.set(turn, event.data.model)
      for (const item of result)
        if (item.turn_id === turn) item.model = event.data.model
    }
    if (
      ["user", "message", "delta", "tool", "tool_delta"].includes(event.kind)
    ) {
      const role =
        event.kind === "user"
          ? "user"
          : event.kind.startsWith("tool")
            ? "tool"
            : "assistant"
      const key = role + ":" + turn + ":" + (event.item_id || turn)
      let item = indexed.get(key)
      if (!item) {
        item = { ...event, key, kind: role, text: "", model: models.get(turn) }
        result.push(item)
        indexed.set(key, item)
      }
      item.text = ["delta", "tool_delta"].includes(event.kind)
        ? item.text + (event.text || "")
        : (event.text ?? item.text)
      item.data = { ...item.data, ...event.data }
    } else if (event.kind === "question" && event.data.request_id) {
      const item = { ...event, key: "question:" + event.data.request_id }
      if (!questions.has(event.data.request_id)) {
        questions.set(event.data.request_id, item)
        result.push(item)
      }
    } else if (["question_answered", "question_closed"].includes(event.kind)) {
      const item = questions.get(event.data.request_id || "")
      if (item) {
        item.closed = true
        item.data = { ...item.data, answers: event.data.answers }
      }
    } else if (event.kind === "turn_completed") {
      for (const item of questions.values())
        if (item.turn_id === event.turn_id) item.closed = true
    } else if (["error", "delivery_error", "activity"].includes(event.kind)) {
      result.push({ ...event, key: "notice:" + event.sequence })
    }
  }
  return result
}
