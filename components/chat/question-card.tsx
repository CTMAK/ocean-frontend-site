"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { type ChatItem, type Question } from "@/lib/ocean/chat"

const questionId = (question: Question, index: number) =>
  question.id || question.question || question.header || String(index)

export function QuestionCard({
  item,
  disabled,
  answer
}: {
  item: ChatItem
  disabled: boolean
  answer: (
    id: string,
    answers: Record<string, string[]>,
    command: string
  ) => Promise<void>
}) {
  const [values, setValues] = useState<Record<string, string[]>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const command = useRef<{ fingerprint: string; id: string }>(null)
  const questions = item.data.questions || []
  const answers = Object.fromEntries(
    questions.map((q, index) => {
      const id = questionId(q, index)
      return [
        id,
        (values[id] || []).map(value =>
          value === "__custom__" ? (custom[id] || "").trim() : value
        )
      ]
    })
  )
  const closed = item.closed || disabled
  return (
    <form
      className="ocean-question"
      onSubmit={async event => {
        event.preventDefault()
        const fingerprint = JSON.stringify(answers)
        if (command.current?.fingerprint !== fingerprint)
          command.current = { fingerprint, id: crypto.randomUUID() }
        setPending(true)
        setError("")
        try {
          await answer(item.data.request_id!, answers, command.current.id)
        } catch (error) {
          setPending(false)
          setError(
            error instanceof Error
              ? error.message
              : "Не удалось отправить ответ"
          )
        }
      }}
    >
      <strong>Вопрос агента</strong>
      {questions.map((q, index) => {
        const id = questionId(q, index)
        const selected = item.data.answers?.[id] || values[id] || []
        const options = q.options || []
        const multiple = q.multiSelect || q.multiple
        return (
          <fieldset key={id} disabled={closed || pending}>
            <legend>{q.question || q.header || "Уточнение"}</legend>
            {options.map(option => (
              <label key={option.label}>
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name={item.key + id}
                  checked={selected.includes(option.label)}
                  onChange={event =>
                    setValues(previous => ({
                      ...previous,
                      [id]: multiple
                        ? event.target.checked
                          ? [...(previous[id] || []), option.label]
                          : (previous[id] || []).filter(v => v !== option.label)
                        : [option.label]
                    }))
                  }
                />
                <span>
                  {option.label}
                  {option.description && <small>{option.description}</small>}
                </span>
              </label>
            ))}
            {options.length > 0 &&
              q.isOther !== false &&
              q.custom !== false && (
                <label>
                  <input
                    type={multiple ? "checkbox" : "radio"}
                    name={item.key + id}
                    checked={selected.includes("__custom__")}
                    onChange={event => {
                      setValues(previous => ({
                        ...previous,
                        [id]: multiple
                          ? event.target.checked
                            ? [...(previous[id] || []), "__custom__"]
                            : (previous[id] || []).filter(
                                v => v !== "__custom__"
                              )
                          : ["__custom__"]
                      }))
                    }}
                  />{" "}
                  Свой ответ
                </label>
              )}
            {(!options.length || selected.includes("__custom__")) && (
              <input
                aria-label={"Ответ: " + (q.question || q.header || id)}
                type={q.isSecret ? "password" : "text"}
                maxLength={4096}
                value={!options.length ? selected[0] || "" : custom[id] || ""}
                onChange={event => {
                  if (!options.length)
                    setValues(previous => ({
                      ...previous,
                      [id]: [event.target.value]
                    }))
                  else
                    setCustom(previous => ({
                      ...previous,
                      [id]: event.target.value
                    }))
                }}
              />
            )}
            {item.data.answers?.[id] && (
              <p>
                {q.isSecret
                  ? "Ответ сохранён"
                  : item.data.answers[id].join(", ")}
              </p>
            )}
          </fieldset>
        )
      })}
      {!closed && (
        <Button
          size="sm"
          disabled={
            pending ||
            !questions.length ||
            Object.values(answers).some(
              values => !values.length || values.some(v => !v.trim())
            )
          }
        >
          {pending ? "Ответ отправлен…" : "Отправить ответ"}
        </Button>
      )}
      {closed && (
        <small>{item.data.answers ? "Ответ принят" : "Вопрос закрыт"}</small>
      )}
      {error && (
        <p role="alert" className="ocean-error">
          {error}
        </p>
      )}
    </form>
  )
}
