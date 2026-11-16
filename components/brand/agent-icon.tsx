import { type Agent } from "@/lib/ocean/sessions"

export function AgentIcon({ agent }: { agent: Agent }) {
  const logo = `url(/agents/${agent}.svg)`
  return (
    <span
      className="ocean-agent-icon"
      data-agent={agent}
      aria-hidden="true"
      style={{ maskImage: logo, WebkitMaskImage: logo }}
    />
  )
}
