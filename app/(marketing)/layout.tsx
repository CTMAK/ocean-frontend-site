import Link from "next/link"
import { Logo } from "./_components/logo"
import { Navbar } from "./_components/navbar"
import "./landing.css"

export default function MarketingLayout({
  children
}: {
  children: React.ReactNode
}) {
  return (
    <div className="landing-page">
      <a href="#landing-main" className="landing-skip">
        Перейти к содержимому
      </a>
      <Navbar />
      <main id="landing-main">{children}</main>
      <footer className="landing-container landing-footer">
        <Link className="landing-logo" href="/" aria-label="Ocean, главная">
          <Logo />
        </Link>
        <nav aria-label="Ссылки в подвале">
          <a href="#features">Возможности</a>
          <a href="#faq">Вопросы</a>
          <Link href="/documents">В рабочую область</Link>
        </nav>
      </footer>
    </div>
  )
}
