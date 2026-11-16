"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"

export function FileConflict({
  remote,
  local,
  apply,
  close
}: {
  remote: string
  local: string
  apply: (text: string) => void
  close: () => void
}) {
  const [text, setText] = useState(local)
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close()
      }}
    >
      <DialogContent className="ocean-file-conflict">
        <DialogHeader>
          <DialogTitle>Сравнить версии файла</DialogTitle>
          <DialogDescription>
            Соберите нужный вариант справа. После применения нажмите «Сохранить»
            в редакторе. Повторные изменения на сервере будут проверены.
          </DialogDescription>
        </DialogHeader>
        <div className="ocean-file-versions">
          <label>
            Версия на сервере
            <textarea aria-label="Версия на сервере" value={remote} readOnly />
          </label>
          <label>
            Ваш вариант
            <textarea
              aria-label="Ваш вариант"
              value={text}
              onChange={event => setText(event.target.value)}
            />
          </label>
        </div>
        <Button onClick={() => apply(text)}>Использовать этот вариант</Button>
      </DialogContent>
    </Dialog>
  )
}
