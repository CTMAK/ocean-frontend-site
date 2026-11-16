import http from "node:http"
import https from "node:https"
import next from "next"
import nextEnv from "@next/env"

const dev = process.argv.includes("--dev")
nextEnv.loadEnvConfig(process.cwd(), dev)
const hostname = process.env.HOSTNAME || "127.0.0.1"
const port = Number(process.env.PORT || 3000)
const backend = new URL(
  (process.env.OCEAN_API_URL || "https://ocean.rowolfs.ru/api/v1").replace(
    /\/+$/,
    ""
  ) + "/"
)
// Next registers its own upgrade listener on the supplied server. Keep it
// behind the dispatcher so the application's upgrades have a single handler.
const nextUpgrades = http.createServer()
const app = next({ dev, hostname, port, httpServer: nextUpgrades })
await app.prepare()
const handler = app.getRequestHandler()
const server = http.createServer(handler)

server.on("upgrade", (req, socket, head) => {
  const path = new URL(req.url, "http://localhost").pathname
  if (!path.startsWith("/ocean-api/")) {
    if (!nextUpgrades.emit("upgrade", req, socket, head)) socket.destroy()
    return
  }
  // This endpoint is a same-origin browser relay. Ocean still authenticates
  // the user's token in the first frame and checks session ownership.
  let sameOrigin = false
  try {
    const origin = new URL(req.headers.origin)
    sameOrigin =
      ["http:", "https:"].includes(origin.protocol) &&
      origin.host === req.headers.host
  } catch {}
  if (
    !sameOrigin ||
    !/^\/ocean-api\/sessions\/[a-f0-9-]{36}\/(chat|terminal)$/.test(path)
  ) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
    return
  }
  const destination = new URL(path.slice("/ocean-api/".length), backend)
  const headers = { ...req.headers, host: destination.host }
  delete headers.origin
  delete headers.cookie
  const transport = destination.protocol === "https:" ? https : http
  const upstream = transport.request(destination, {
    method: "GET",
    headers,
    timeout: 10000
  })
  upstream.on("upgrade", (response, remote, upstreamHead) => {
    upstream.setTimeout(0)
    const lines = response.rawHeaders.reduce(
      (all, value, index, raw) =>
        index % 2 ? all : [...all, raw[index] + ": " + raw[index + 1]],
      []
    )
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" + lines.join("\r\n") + "\r\n\r\n"
    )
    if (upstreamHead.length) socket.write(upstreamHead)
    if (head.length) remote.write(head)
    socket.pipe(remote).pipe(socket)
    socket.on("close", () => remote.destroy())
    remote.on("close", () => socket.destroy())
    remote.on("error", () => socket.destroy())
  })
  upstream.on("response", response => {
    response.resume()
    socket.end(
      "HTTP/1.1 " +
        response.statusCode +
        " Upstream response\r\nConnection: close\r\n\r\n"
    )
  })
  upstream.on("timeout", () => upstream.destroy())
  upstream.on("error", () => socket.destroy())
  socket.on("error", () => upstream.destroy())
  socket.on("close", () => upstream.destroy())
  upstream.end()
})
server.listen(port, hostname, () =>
  console.log("Ocean listening on http://" + hostname + ":" + port)
)
