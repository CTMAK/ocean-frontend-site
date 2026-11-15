import type { DocEditor } from "./internal/editor/types"
declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: {
        new (id: string, config: Record<string, unknown>): DocEditor
        version(): string
      }
    }
  }
}
export {}

