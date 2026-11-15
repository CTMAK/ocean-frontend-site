"use client"

import { useState } from "react"
import { ChevronDown, FileText, FolderOpen } from "lucide-react"

const documents = [
  {
    filename: "план.md",
    heading: "План исследования",
    note: "Собрать материалы для первой главы.",
    lines: [
      "Составить список источников",
      "Сравнить подходы",
      "Подготовить черновик"
    ]
  },
  {
    filename: "источники.md",
    heading: "Список источников",
    note: "Литература и данные для обзора.",
    lines: [
      "Учебник по теме исследования",
      "Статьи из университетской базы",
      "Данные открытых исследований"
    ]
  },
  {
    filename: "вопросы.md",
    heading: "Вопросы для обсуждения",
    note: "Уточнить на следующей встрече.",
    lines: [
      "Какие данные взять для сравнения?",
      "Где искать примеры?",
      "Когда показать черновик?"
    ]
  }
]

export function WorkspacePreview() {
  const [selected, setSelected] = useState(0)
  const document = documents[selected]

  return (
    <figure className="landing-preview">
      <div className="landing-window">
        <div className="landing-window-header">
          <span className="landing-window-brand">Ocean</span>
          <span className="landing-window-divider" aria-hidden="true" />
          <span>Исследование</span>
          <span className="landing-window-preview-label">Демо проекта</span>
        </div>
        <div className="landing-window-body">
          <div className="landing-window-sidebar">
            <div className="landing-window-sidebar-title">Файлы проекта</div>
            <div className="landing-window-folder">
              <ChevronDown size={12} aria-hidden="true" />
              <FolderOpen size={15} aria-hidden="true" />
              Материалы
            </div>
            <div
              className="landing-window-tree"
              role="group"
              aria-label="Файлы в демо"
            >
              {documents.map(({ filename }, index) => (
                <button
                  key={filename}
                  type="button"
                  aria-pressed={index === selected}
                  onClick={() => setSelected(index)}
                >
                  <FileText size={14} aria-hidden="true" />
                  <span>{filename}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="landing-window-editor" aria-live="polite">
            <div className="landing-window-toolbar">
              <FileText size={14} aria-hidden="true" />
              <b>{document.filename}</b>
            </div>
            <div className="landing-window-code">
              <strong>
                <span>#</span> {document.heading}
              </strong>
              <p>{document.note}</p>
              <ul>
                {document.lines.map(line => (
                  <li key={line}>
                    <span aria-hidden="true">–</span> {line}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
      <figcaption>Выбери файл, чтобы посмотреть содержимое</figcaption>
    </figure>
  )
}
