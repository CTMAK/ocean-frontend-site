import { MessageSquare, Terminal } from "lucide-react"
import { type SessionMode } from "@/lib/ocean/sessions"

export function SessionModeSwitch({
  mode,
  onChange,
  disabled
}: {
  mode: SessionMode
  onChange: (mode: SessionMode) => void
  disabled?: boolean
}) {
  return (
    <div className="ocean-session-mode" role="group" aria-label="Режим сессий">
      <button
        type="button"
        aria-pressed={mode === "chat"}
        disabled={disabled}
        onClick={() => onChange("chat")}
      >
        <MessageSquare size={13} />
        Чат
      </button>
      <button
        type="button"
        aria-pressed={mode === "terminal"}
        disabled={disabled}
        onClick={() => onChange("terminal")}
      >
        <Terminal size={13} />
        Терминал
      </button>
    </div>
  )
}
