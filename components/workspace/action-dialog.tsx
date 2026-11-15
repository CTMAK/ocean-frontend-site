"use client"

import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { errorMessage } from "@/lib/ocean/api"

export type Action = {
  title: string
  label: string
  prompt: string
  initial?: string
  field?: string
  maxLength?: number
  danger?: boolean
  run: (value: string) => Promise<void>
}

export function ActionDialog({
  action,
  close
}: {
  action: Action
  close: () => void
}) {
  const [value, setValue] = useState(action.initial ?? "")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await action.run(value.trim())
      close()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action.title}</DialogTitle>
          <DialogDescription>{action.prompt}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          {action.field && (
            <label className="grid gap-2 text-sm">
              {action.field}
              <Input
                value={value}
                onChange={event => setValue(event.target.value)}
                required
                maxLength={action.maxLength}
                disabled={busy}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="ocean-error">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={close}
              disabled={busy}
            >
              Отмена
            </Button>
            <Button
              className={action.danger ? undefined : "ocean-primary"}
              variant={action.danger ? "destructive" : "default"}
              disabled={busy || Boolean(action.field && !value.trim())}
            >
              {busy ? "Выполняется…" : action.label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
