import { ModeToggle } from "@/components/mode-toggle"
import Link from "next/link"
import { Logo } from "./logo"

export function Navbar() {
  return (
    <header className="landing-header">
      <div className="landing-container landing-nav">
        <Link className="landing-logo" href="/" aria-label="Ocean, главная">
          <Logo />
        </Link>
        <div className="landing-nav-actions">
          <Link className="landing-sign-in" href="/documents">
            Войти
          </Link>
          <a className="landing-button landing-intro-link" href="#features">
            Знакомство с Ocean
          </a>
          <ModeToggle />
        </div>
      </div>
    </header>
  )
}
