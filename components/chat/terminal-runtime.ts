type Disposable = { dispose: () => void }
export type BrowserTerminal = {
  buffer: {
    active: {
      length: number
      getLine: (
        row: number
      ) => { translateToString: (trim: boolean) => string } | undefined
    }
  }
  registerLinkProvider: (provider: {
    provideLinks: (y: number, callback: (links: TerminalLink[]) => void) => void
  }) => Disposable
  cols: number
  rows: number
  options: { disableStdin: boolean }
  open: (element: HTMLElement) => void
  loadAddon: (addon: unknown) => void
  write: (data: string | Uint8Array) => void
  focus: () => void
  dispose: () => void
  onData: (listener: (data: string) => void) => Disposable
  onResize: (
    listener: (size: { cols: number; rows: number }) => void
  ) => Disposable
  attachCustomKeyEventHandler: (
    handler: (event: KeyboardEvent) => boolean
  ) => void
}
export type TerminalLink = {
  text: string
  range: { start: { x: number; y: number }; end: { x: number; y: number } }
  activate: (event: MouseEvent, uri: string) => void
}
type Library = {
  Terminal: new (options: Record<string, unknown>) => BrowserTerminal
  FitAddon: { FitAddon: new () => { fit: () => void } }
  WebLinksAddon: {
    WebLinksAddon: new (
      handler: (event: MouseEvent, uri: string) => void
    ) => unknown
  }
}
const pending = new Map<string, Promise<void>>()

function script(src: string) {
  let promise = pending.get(src)
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const node = document.createElement("script")
      node.src = src
      node.onload = () => resolve()
      node.onerror = () => {
        pending.delete(src)
        node.remove()
        reject(new Error("Не удалось загрузить терминал"))
      }
      document.head.append(node)
    })
    pending.set(src, promise)
  }
  return promise
}

export async function terminalRuntime(): Promise<Library> {
  const runtime = window as unknown as Library
  if (!runtime.Terminal) await script("/terminal-assets/xterm.js")
  if (!runtime.FitAddon) await script("/terminal-assets/addon-fit.js")
  if (!runtime.WebLinksAddon)
    await script("/terminal-assets/addon-web-links.js")
  return runtime
}
