import type { BrowserTerminal, TerminalLink } from "./terminal-runtime"

// TUIs redraw wrapped URLs without marking terminal soft wraps.
export function wrappedTerminalLinks(
  terminal: BrowserTerminal,
  y: number,
  activate: TerminalLink["activate"]
): TerminalLink[] {
  const buffer = terminal.buffer.active
  const links: TerminalLink[] = []
  for (let row = Math.max(0, y - 32); row < y; row++) {
    const line = buffer.getLine(row)?.translateToString(true) || ""
    const match = /https?:\/\/[^\s"'<>`]+/.exec(line)
    if (
      !match ||
      !match[0].includes("?") ||
      match.index + match[0].length !== line.length ||
      line.length < 40
    )
      continue
    const following = buffer.getLine(row + 1)?.translateToString(true) || ""
    if (terminal.cols - line.length > 8 && following.length < line.length - 8)
      continue
    let uri = match[0],
      end = row,
      endX = line.length
    while (end + 1 < buffer.length && end - row < 32 && uri.length < 8192) {
      const next = buffer.getLine(end + 1)?.translateToString(true) || ""
      const part = next.trimStart()
      if (
        !part ||
        /[\s"'<>`]/.test(part) ||
        /^https?:\/\//.test(part) ||
        next.length - part.length > match.index ||
        next.length > line.length
      )
        break
      uri += part
      end++
      endX = next.length
      if (line.length - next.length > 8) break
    }
    if (end === row || y - 1 > end) continue
    try {
      new URL(uri)
    } catch {
      continue
    }
    links.push({
      text: uri,
      range: {
        start: { x: match.index + 1, y: row + 1 },
        end: { x: endX, y: end + 1 }
      },
      activate
    })
  }
  return links
}
