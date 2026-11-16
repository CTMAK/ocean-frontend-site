"use client"

import { type DragEvent, useEffect, useRef, useState } from "react"

const hasFiles = (transfer: DataTransfer) =>
  Array.from(transfer.types).includes("Files")

export function useTreeUpload({
  root,
  canUpload,
  expand,
  upload,
  reject
}: {
  root: string
  canUpload: (directory: string) => boolean
  expand: (directory: string) => void
  upload: (files: File[], directory: string) => Promise<void>
  reject: (message: string) => void
}) {
  const [target, setTarget] = useState<{
    directory: string
    allowed: boolean
  }>()
  const hovered = useRef<string | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const expandRef = useRef(expand)
  useEffect(() => {
    expandRef.current = expand
  }, [expand])

  function clear() {
    clearTimeout(timer.current)
    hovered.current = undefined
    setTarget(undefined)
  }

  useEffect(() => {
    const clear = () => {
      clearTimeout(timer.current)
      hovered.current = undefined
      setTarget(undefined)
    }
    const outside = (event: globalThis.DragEvent) => {
      if (
        !event.dataTransfer ||
        !hasFiles(event.dataTransfer) ||
        event.defaultPrevented
      )
        return
      event.preventDefault()
      event.dataTransfer.dropEffect = "none"
      clear()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear()
    }
    document.addEventListener("dragover", outside)
    document.addEventListener("drop", outside)
    window.addEventListener("dragend", clear)
    window.addEventListener("blur", clear)
    window.addEventListener("keydown", escape)
    return () => {
      clearTimeout(timer.current)
      document.removeEventListener("dragover", outside)
      document.removeEventListener("drop", outside)
      window.removeEventListener("dragend", clear)
      window.removeEventListener("blur", clear)
      window.removeEventListener("keydown", escape)
    }
  }, [])

  function directoryAt(event: DragEvent<HTMLElement>) {
    const row =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-upload-directory]")
        : null
    return row && event.currentTarget.contains(row)
      ? row.dataset.uploadDirectory!
      : root
  }

  function over(event: DragEvent<HTMLElement>) {
    if (!hasFiles(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    const directory = directoryAt(event)
    const allowed = canUpload(directory)
    event.dataTransfer.dropEffect = allowed ? "copy" : "none"
    setTarget(current =>
      current?.directory === directory && current.allowed === allowed
        ? current
        : { directory, allowed }
    )
    if (hovered.current !== directory) {
      clearTimeout(timer.current)
      hovered.current = directory
      if (allowed)
        timer.current = setTimeout(() => expandRef.current(directory), 650)
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (event.clientY < rect.top + 28) event.currentTarget.scrollBy(0, -12)
    else if (event.clientY > rect.bottom - 28)
      event.currentTarget.scrollBy(0, 12)
  }

  return {
    target,
    handlers: {
      onDragEnter: over,
      onDragOver: over,
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return
        const rect = event.currentTarget.getBoundingClientRect()
        if (
          event.clientX > rect.left &&
          event.clientX < rect.right &&
          event.clientY > rect.top &&
          event.clientY < rect.bottom
        )
          return
        clear()
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!hasFiles(event.dataTransfer)) return
        event.preventDefault()
        event.stopPropagation()
        const directory = directoryAt(event)
        const files = Array.from(event.dataTransfer.files)
        const hasDirectory = Array.from(event.dataTransfer.items).some(
          item => item.webkitGetAsEntry?.()?.isDirectory
        )
        clear()
        if (!canUpload(directory))
          return reject("В эту папку сейчас нельзя загрузить файлы.")
        if (hasDirectory)
          return reject(
            "Перетащите файлы из папки. Загрузка папок целиком пока не поддерживается."
          )
        if (files.length) void upload(files, directory)
      }
    }
  }
}
