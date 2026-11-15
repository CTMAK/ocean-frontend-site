"use client"

import { useEffect, useState } from "react"
import { FileText, Search } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { errorMessage, type OceanApi } from "@/lib/ocean/api"
import { listDirectory, type Entry } from "@/lib/ocean/projects"

export function FileSearch({
  api,
  project,
  close,
  onOpen
}: {
  api: OceanApi
  project: string
  close: () => void
  onOpen: (path: string) => void
}) {
  const [files, setFiles] = useState<Entry[]>([])
  const [query, setQuery] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    async function scan() {
      const directories = [""]
      try {
        for (let index = 0; index < directories.length; index++) {
          const entries = await listDirectory(
            api,
            project,
            directories[index],
            controller.signal
          )
          if (controller.signal.aborted) return
          const found = entries.filter(entry => entry.kind === "file")
          for (const entry of entries)
            if (entry.kind === "directory") directories.push(entry.path)
          if (found.length) setFiles(previous => [...previous, ...found])
        }
      } catch (error) {
        if (!controller.signal.aborted) setError(errorMessage(error))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void scan()
    return () => controller.abort()
  }, [api, project])

  const term = query.trim().toLocaleLowerCase()
  const matches = files.filter(file =>
    file.path.toLocaleLowerCase().includes(term)
  )
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close()
      }}
    >
      <DialogContent className="ocean-search-dialog">
        <DialogHeader>
          <DialogTitle>Поиск файлов</DialogTitle>
          <DialogDescription>
            По имени и пути в текущем проекте
          </DialogDescription>
        </DialogHeader>
        <form
          className="ocean-search-input"
          onSubmit={event => {
            event.preventDefault()
            if (matches[0]) onOpen(matches[0].path)
          }}
        >
          <Search size={18} />
          <Input
            aria-label="Имя или путь файла"
            placeholder="Имя или путь файла"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </form>
        {loading && <p role="status">Читаем дерево файлов…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && !matches.length && <p>Файлы не найдены.</p>}
        <ul className="ocean-search-results">
          {matches.slice(0, 80).map(file => (
            <li key={file.path}>
              <button
                type="button"
                className="ocean-sidebar-action"
                onClick={() => onOpen(file.path)}
              >
                <FileText size={16} />
                <span className="ocean-truncate">{file.path}</span>
              </button>
            </li>
          ))}
        </ul>
        {matches.length > 80 && (
          <p>Найдено {matches.length} файлов. Уточните запрос.</p>
        )}
      </DialogContent>
    </Dialog>
  )
}
