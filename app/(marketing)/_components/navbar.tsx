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
        <nav className="landing-nav-links" aria-label="О сайте">
          <a href="#features">Возможности</a>
          <a href="#inside">Интерфейс</a>
          <a href="#faq">Вопросы</a>
        </nav>
        <div className="landing-nav-actions">
          <ModeToggle />
          <Link className="landing-sign-in" href="/documents">
            Войти
          </Link>
        </div>
      </div>
    </header>
  )
}
