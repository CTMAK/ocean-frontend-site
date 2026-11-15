import Link from "next/link"
import {
  ArrowRight,
  ChevronDown,
  FolderOpen,
  FolderTree,
  SquarePen
} from "lucide-react"
import { WorkspacePreview } from "./_components/workspace-preview"

const features = [
  {
    icon: FolderOpen,
    title: "Отдельный проект для каждого дела",
    example: ["Курсовая", "Работа", "Личные заметки"],
    description:
      "Собирай материалы курсовой, рабочие документы и личные заметки в отдельных проектах."
  },
  {
    icon: FolderTree,
    title: "Папки, как тебе удобно",
    example: ["Курсовая", "Материалы", "Источники"],
    description:
      "Вкладывай папки друг в друга, переименовывай файлы и держи структуру проекта перед глазами."
  },
  {
    icon: SquarePen,
    title: "Редактор прямо в браузере",
    example: ["план.md", "заметки.txt", "пример.py"],
    description:
      "Открой заметку, Markdown или код из дерева файлов. Для большой правки разверни редактор на весь экран."
  }
]

export default function MarketingPage() {
  return (
    <>
      <section
        className="landing-hero"
        aria-labelledby="landing-title"
        id="overview"
      >
        <div className="landing-container landing-hero-content">
          <div className="landing-copy">
            <h1 id="landing-title">
              Твоё цифровое пространство
              <br className="landing-hero-break" /> для идей, проектов и
              продуктивности.{" "}
              <span className="landing-hero-welcome">
                Добро пожаловать в <em>Ocean!</em>
              </span>
            </h1>
            <p>
              Веди записи, собирай материалы проектов и работай с документами и
              ИИ-агентами в одном месте.
            </p>
            <div className="landing-actions">
              <Link className="landing-button" href="/documents">
                Открыть Ocean <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
        <svg
          className="landing-wave"
          viewBox="0 0 1440 220"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="ocean-wave" x2="100%" y2="0%">
              <stop stopColor="#0059FF" />
              <stop offset="55%" stopColor="#008DF2" />
              <stop offset="100%" stopColor="#00D5F2" />
            </linearGradient>
          </defs>
          <path
            fill="url(#ocean-wave)"
            opacity=".22"
            d="M0 99C149 105 224 18 385 24S636 100 789 90 1058 10 1202 38 1350 100 1440 91V220H0Z"
          />
          <path
            fill="url(#ocean-wave)"
            opacity=".36"
            d="M0 79C160 47 258 47 379 72S612 131 778 88 1008 39 1145 60 1340 117 1440 89V220H0Z"
          />
          <path
            fill="url(#ocean-wave)"
            d="M0 105C150 95 210 45 359 52S604 119 742 110 948 49 1097 53 1329 108 1440 108V220H0Z"
          />
        </svg>
      </section>

      <section
        className="landing-container landing-story"
        aria-labelledby="landing-story-title"
      >
        <span className="landing-overline">ПРОСТРАНСТВО ДЛЯ ИДЕЙ И ЗНАНИЙ</span>
        <div>
          <h2 id="landing-story-title">
            Большие идеи складываются
            <br />
            из маленьких заметок.
          </h2>
          <p>
            План на неделю, материалы к исследованию, первый черновик. Собери
            всё вокруг своего проекта, чтобы легко возвращаться к работе.
          </p>
        </div>
      </section>

      <section
        className="landing-container landing-features"
        aria-labelledby="landing-features-title"
        id="features"
      >
        <h2 id="landing-features-title">Всё для твоего проекта</h2>
        <div className="landing-feature-grid">
          {features.map(({ icon: Icon, title, description, example }) => (
            <article key={title} className="landing-feature">
              <div className="landing-feature-icon">
                <Icon size={22} aria-hidden="true" />
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
              <ul className="landing-feature-example" aria-label="Примеры">
                {example.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section
        className="landing-showcase"
        id="inside"
        aria-labelledby="inside-title"
      >
        <div className="landing-container landing-showcase-grid">
          <div>
            <span className="landing-overline">ВНУТРИ OCEAN</span>
            <h2 id="inside-title">
              От первой мысли
              <br />
              до своего проекта.
            </h2>
            <p>
              Структура всегда под рукой. Переключай файлы слева и продолжай
              работать в редакторе справа.
            </p>
            <Link className="landing-text-link" href="/documents">
              Перейти в рабочую область <ArrowRight size={17} />
            </Link>
          </div>
          <WorkspacePreview />
        </div>
      </section>

      <section
        className="landing-container landing-audience"
        aria-labelledby="audience-title"
      >
        <h2 id="audience-title">У каждого свой Ocean</h2>
        <div className="landing-audience-grid">
          <article>
            <span>Для учёбы</span>
            <h3>Разложи знания по полочкам</h3>
            <p>Конспекты, источники и материалы курсовой в одном проекте.</p>
            <div>
              Семестр <ArrowRight size={14} /> Предмет <ArrowRight size={14} />{" "}
              Конспект
            </div>
          </article>
          <article>
            <span>Для работы</span>
            <h3>Сохрани контекст задачи</h3>
            <p>
              Рабочие записи, технические решения и черновики рядом с проектом.
            </p>
            <div>
              Проект <ArrowRight size={14} /> Материалы <ArrowRight size={14} />{" "}
              План
            </div>
          </article>
          <article>
            <span>Для себя</span>
            <h3>Дай идеям вырасти</h3>
            <p>
              Запиши мысль сегодня и возвращайся к ней, когда появится
              продолжение.
            </p>
            <div>
              Идея <ArrowRight size={14} /> Заметки <ArrowRight size={14} />{" "}
              Черновик
            </div>
          </article>
        </div>
      </section>

      <section
        className="landing-faq"
        aria-labelledby="landing-questions-title"
        id="faq"
      >
        <div className="landing-container landing-faq-grid">
          <div>
            <h2 id="landing-questions-title">Перед началом</h2>
            <p>Что нужно, чтобы открыть свой первый проект.</p>
          </div>
          <div className="landing-questions">
            <details>
              <summary>
                Как войти в Ocean? <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <p>
                Нажми «Открыть Ocean» и введи логин и пароль своего аккаунта.
              </p>
            </details>
            <details>
              <summary>
                Нужно ли устанавливать приложение?{" "}
                <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <p>
                Ocean работает в браузере. После входа можно создать пустой
                проект и добавить в него файлы и папки.
              </p>
            </details>
            <details>
              <summary>
                Кто видит мои проекты?{" "}
                <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <p>Твои проекты и файлы доступны в твоём аккаунте Ocean.</p>
            </details>
          </div>
        </div>
      </section>

      <div className="landing-container">
        <section
          className="landing-start"
          aria-labelledby="landing-start-title"
        >
          <div>
            <h2 id="landing-start-title">Дай проекту своё место</h2>
            <p>Войди в Ocean и создай первую папку.</p>
          </div>
          <Link className="landing-button" href="/documents">
            Открыть Ocean <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </>
  )
}
