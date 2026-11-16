/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require(
    process.env.PLAYWRIGHT_MODULE || "playwright-core"
  ),
  fs = require("fs"),
  assert = require("assert/strict"),
  crypto = require("crypto")
const c = JSON.parse(fs.readFileSync(process.env.OCEAN_TEST_ACCOUNT_FILE)),
  fixture = {},
  r = { checks: [], errors: [] }
let project
const base = process.env.OCEAN_TEST_URL || "http://127.0.0.1:3100"
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium-browser",
    args: ["--no-sandbox"]
  })
  const context = await b.newContext({
    viewport: { width: 1600, height: 1000 },
    timezoneId: "Europe/Moscow"
  })
  await context.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory()
      return (window.__syncdir = await root.getDirectoryHandle(
        "Ocean browser fixture",
        { create: true }
      ))
    }
  })
  const p = await context.newPage()
  p.setDefaultTimeout(45000)
  p.on("pageerror", e => r.errors.push(e.message))
  p.on("dialog", d => d.accept())
  const ok = n => {
    r.checks.push(n)
    console.log("PASS " + n)
  }
  async function api(path, method = "GET", body) {
    return p.evaluate(
      async ({ path, method, body }) => {
        const res = await fetch("/ocean-api" + path, {
          method,
          headers: {
            Authorization:
              "Bearer " + sessionStorage.getItem("ocean.access-token"),
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID()
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) })
        })
        return { status: res.status, data: await res.json().catch(() => null) }
      },
      { path, method, body }
    )
  }
  async function done(res) {
    assert.equal(res.status, 202, JSON.stringify(res.data))
    for (let i = 0; i < 120; i++) {
      const op = (await api("/operations/" + res.data.operation_id)).data
      if (op.status === "Succeeded") return op.result
      if (!["Queued", "Running"].includes(op.status))
        throw new Error(JSON.stringify(op.error))
      await p.waitForTimeout(250)
    }
    throw new Error("operation timeout")
  }
  async function local(path, text) {
    return p.evaluate(
      async ({ path, text }) => {
        let dir = window.__syncdir
        const parts = path.split("/")
        for (const part of parts.slice(0, -1))
          dir = await dir.getDirectoryHandle(part, { create: true })
        const handle = await dir.getFileHandle(parts.at(-1), {
          create: text !== undefined
        })
        if (text !== undefined) {
          const w = await handle.createWritable()
          await w.write(text)
          await w.close()
        }
        return (await handle.getFile()).text()
      },
      { path, text }
    )
  }
  async function localWait(path, text) {
    for (let i = 0; i < 100; i++) {
      try {
        if ((await local(path)) === text) return
      } catch {}
      await p.waitForTimeout(250)
    }
    throw new Error("local file did not reach " + text)
  }
  async function server(path = "note.txt") {
    const res = await api(
      "/projects/" + project + "/files/content?" + new URLSearchParams({ path })
    )
    assert.equal(res.status, 200)
    return res.data
  }
  async function serverWait(text, path = "note.txt") {
    for (let i = 0; i < 100; i++) {
      try {
        if (
          Buffer.from((await server(path)).content, "base64").toString() ===
          text
        )
          return
      } catch {}
      await p.waitForTimeout(250)
    }
    throw new Error("server file did not reach " + text)
  }
  async function external(text) {
    const old = await server(),
      token = await p.evaluate(() =>
        sessionStorage.getItem("ocean.access-token")
      )
    const res = await p.request.put(
      base + "/ocean-api/projects/" + project + "/files/content?path=note.txt",
      {
        headers: {
          Authorization: "Bearer " + token,
          "Idempotency-Key": crypto.randomUUID()
        },
        data: {
          content: Buffer.from(text).toString("base64"),
          expected_revision: old.revision
        }
      }
    )
    await done({ status: res.status(), data: await res.json() })
  }
  async function markers() {
    return p.evaluate(async () => {
      const out = []
      for await (const [name, h] of window.__syncdir.entries())
        if (name.startsWith("1 saved at ") || name.startsWith("Saved "))
          out.push({
            name,
            size: (await h.getFile()).size,
            lastModified: (await h.getFile()).lastModified
          })
      return out
    })
  }
  try {
    await p.goto(base + "/documents")
    await p.getByLabel("Логин", { exact: true }).fill(c.username)
    await p.getByLabel("Пароль", { exact: true }).fill(c.password)
    await p.getByRole("button", { name: "Войти", exact: true }).click()
    await p.getByRole("button", { name: "Меню аккаунта" }).waitFor()
    fixture.name = "Local sync check " + Date.now()
    project = (
      await done(
        await api("/projects", "POST", {
          name: fixture.name,
          quota_policy: process.env.OCEAN_TEST_QUOTA || "test"
        })
      )
    ).project_id
    r.project = project
    for (const [path, text] of [
      ["note.txt", "server initial"],
      ["binary.bin", "binary fixture\u0000\u0001"]
    ])
      await done(
        await api(
          "/projects/" +
            project +
            "/files/content?" +
            new URLSearchParams({ path }),
          "PUT",
          {
            content: Buffer.from(text).toString("base64"),
            expected_revision: null
          }
        )
      )
    await p.reload()
    await p.getByRole("button", { name: "Проект", exact: true }).click()
    await p
      .getByRole("menuitemradio", { name: fixture.name, exact: true })
      .click()
    await p.getByRole("button", { name: "note.txt", exact: true }).click()
    const editor = p.getByRole("textbox", { name: "Содержимое файла" })
    await p
      .getByRole("button", { name: "Синхронизация с компьютером", exact: true })
      .click()
    await p.getByRole("button", { name: "Выбрать папку", exact: true }).click()
    for (let i = 0; i < 100 && (await markers()).length === 0; i++)
      await p.waitForTimeout(250)
    await p
      .locator('.ocean-local-sync-dialog [role="status"]')
      .filter({ hasText: "Синхронизация включена" })
      .waitFor()
    await p.waitForTimeout(700)
    const initial = await markers()
    assert.equal(initial.length, 1)
    assert.match(initial[0].name, /^1 saved at .+ │ .+$/u)
    assert.ok(!initial[0].name.endsWith(".txt"))
    assert.doesNotMatch(initial[0].name, /[<>:"/\\|?*\x00-\x1f]/u)
    assert.equal(initial[0].size, 0)
    assert.equal(
      await local("note.txt"),
      Buffer.from((await server()).content, "base64").toString()
    )
    const binary = await p.evaluate(async () =>
      Array.from(
        new Uint8Array(
          await (
            await (await window.__syncdir.getFileHandle("binary.bin")).getFile()
          ).arrayBuffer()
        )
      )
    )
    assert.ok(
      Buffer.from(binary).equals(
        Buffer.from((await server("binary.bin")).content, "base64")
      )
    )
    ok(
      "real_browser_file_handles_copy_text_and_binary_and_write_empty_english_marker"
    )
    await p.getByRole("button", { name: "Close", exact: true }).click()
    await p.waitForTimeout(3500)
    assert.deepEqual(await markers(), initial)
    const list = (await api("/projects/" + project + "/files?path=")).data
      .entries
    assert.ok(
      !list.some(
        name => name.startsWith("1 saved at ") || name.startsWith("Saved ")
      )
    )
    ok("idle_scans_do_not_change_marker_and_marker_is_never_uploaded")
    await p.evaluate(() => {
      const Original = Date
      window.Date = class extends Original {
        constructor(...args) {
          super(...(args.length ? args : [Original.now() + 60000]))
        }
        static now() {
          return Original.now()
        }
      }
    })
    await editor.fill("frontend mirrored immediately")
    await serverWait("frontend mirrored immediately")
    await localWait("note.txt", "frontend mirrored immediately")
    let next = []
    for (let i = 0; i < 50; i++) {
      next = await markers()
      if (next.length === 1 && next[0].name !== initial[0].name) break
      await p.waitForTimeout(100)
    }
    assert.equal(next.length, 1)
    assert.notEqual(next[0].name, initial[0].name)
    assert.equal(next[0].size, 0)
    ok("frontend_autosave_updates_local_copy_and_replaces_previous_time_marker")
    await local("note.txt", "local file edit")
    await serverWait("local file edit")
    await p.waitForFunction(
      () =>
        document.querySelector('textarea[aria-label="Содержимое файла"]')
          ?.value === "local file edit"
    )
    ok("local_edit_uploads_to_ocean_and_updates_clean_frontend")
    await local("From computer/new.txt", "new local file")
    await serverWait("new local file", "From computer/new.txt")
    ok("new_local_directories_and_files_upload_with_permissions_and_cas")
    let release, seen
    const gate = new Promise(res => (release = res)),
      started = new Promise(res => (seen = res))
    let held = false
    const packets = []
    await p.route("**/ocean-api/projects/*/files/content?*", async route => {
      if (route.request().method() === "PUT") {
        const body = route.request().postDataJSON()
        packets.push(Buffer.from(body.content, "base64").toString())
        if (
          !held &&
          Buffer.from(body.content, "base64").toString() ===
            "frontend higher priority"
        ) {
          held = true
          seen()
          await gate
        }
      }
      await route.continue()
    })
    await editor.fill("frontend higher priority")
    await Promise.race([
      started,
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("frontend save did not start")), 10000)
      )
    ])
    await local("note.txt", "folder lower priority")
    await p.waitForTimeout(3500)
    assert.ok(!packets.includes("folder lower priority"))
    release()
    await serverWait("frontend higher priority")
    await localWait("note.txt", "frontend higher priority")
    await p.unroute("**/ocean-api/projects/*/files/content?*")
    ok("dirty_frontend_blocks_local_folder_upload_and_its_save_wins")
    let releaseFolder, releaseFront, seenFolder, seenFront
    const folderGate = new Promise(res => (releaseFolder = res)),
      frontGate = new Promise(res => (releaseFront = res)),
      folderStarted = new Promise(res => (seenFolder = res)),
      frontStarted = new Promise(res => (seenFront = res))
    let folderHeld = false,
      frontHeld = false
    await p.route("**/ocean-api/projects/*/files/content?*", async route => {
      if (route.request().method() === "PUT") {
        const value = Buffer.from(
          route.request().postDataJSON().content,
          "base64"
        ).toString()
        if (value === "folder already sending" && !folderHeld) {
          folderHeld = true
          seenFolder()
          await folderGate
        } else if (value === "frontend rebase wins" && !frontHeld) {
          frontHeld = true
          seenFront()
          await frontGate
        }
      }
      await route.continue()
    })
    await local("note.txt", "folder already sending")
    await Promise.race([
      folderStarted,
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("folder upload did not start")), 15000)
      )
    ])
    await editor.fill("frontend rebase wins")
    await Promise.race([
      frontStarted,
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new Error("front rebase save did not start")),
          10000
        )
      )
    ])
    releaseFolder()
    await serverWait("folder already sending")
    assert.equal(await editor.inputValue(), "frontend rebase wins")
    releaseFront()
    await serverWait("frontend rebase wins")
    await localWait("note.txt", "frontend rebase wins")
    assert.equal(await editor.inputValue(), "frontend rebase wins")
    await p.unroute("**/ocean-api/projects/*/files/content?*")
    ok("frontend_rebases_over_inflight_folder_upload_without_losing_keystrokes")
    let releaseLow, seenLow
    const lowGate = new Promise(res => (releaseLow = res)),
      lowStarted = new Promise(res => (seenLow = res))
    held = false
    await p.route("**/ocean-api/projects/*/files/content?*", async route => {
      if (
        route.request().method() === "PUT" &&
        !held &&
        Buffer.from(
          route.request().postDataJSON().content,
          "base64"
        ).toString() === "stale local attempt"
      ) {
        held = true
        seenLow()
        await lowGate
      }
      await route.continue()
    })
    await local("note.txt", "stale local attempt")
    await Promise.race([
      lowStarted,
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new Error("local stale save did not start")),
          15000
        )
      )
    ])
    await external("server highest priority")
    releaseLow()
    await localWait("note.txt", "server highest priority")
    await p.waitForFunction(
      () =>
        document.querySelector('textarea[aria-label="Содержимое файла"]')
          ?.value === "server highest priority"
    )
    await p.unroute("**/ocean-api/projects/*/files/content?*")
    ok("server_cas_wins_over_concurrent_local_upload_and_refreshes_both_copies")
    await p.evaluate(async () => window.__syncdir.removeEntry("note.txt"))
    await localWait("note.txt", "server highest priority")
    assert.equal(
      Buffer.from((await server()).content, "base64").toString(),
      "server highest priority"
    )
    ok("local_deletion_does_not_delete_server_file")
    const remove = await server("From computer/new.txt")
    await done(
      await api(
        "/projects/" +
          project +
          "/files?" +
          new URLSearchParams({
            path: "From computer/new.txt",
            expected_revision: remove.revision
          }),
        "DELETE"
      )
    )
    await p.waitForTimeout(6500)
    assert.equal(
      (
        await api(
          "/projects/" +
            project +
            "/files/content?path=From%20computer%2Fnew.txt"
        )
      ).status,
      404
    )
    await assert.rejects(() => local("From computer/new.txt"))
    ok("server_deleted_file_is_removed_from_local_copy_without_resurrection")
    await done(
      await api(
        "/projects/" +
          project +
          "/files?" +
          new URLSearchParams({ path: "From computer" }),
        "DELETE"
      )
    )
    for (let i = 0; i < 100; i++) {
      const exists = await p.evaluate(async () => {
        try {
          await window.__syncdir.getDirectoryHandle("From computer")
          return true
        } catch (error) {
          if (error.name === "NotFoundError") return false
          throw error
        }
      })
      if (!exists) break
      await p.waitForTimeout(100)
    }
    await assert.rejects(() =>
      p.evaluate(() => window.__syncdir.getDirectoryHandle("From computer"))
    )
    ok("server_deleted_directory_is_removed_from_local_copy")

    await p
      .getByRole("button", { name: "Синхронизация с компьютером", exact: true })
      .click()
    await p.getByRole("button", { name: "Приостановить", exact: true }).click()
    await p.getByRole("button", { name: "Close", exact: true }).click()
    await local("note.txt", "paused local change")
    await p.waitForTimeout(3500)
    assert.equal(
      Buffer.from((await server()).content, "base64").toString(),
      "server highest priority"
    )
    await p
      .getByRole("button", { name: "Синхронизация с компьютером", exact: true })
      .click()
    await p.getByRole("button", { name: "Возобновить", exact: true }).click()
    await p.getByRole("button", { name: "Close", exact: true }).click()
    await serverWait("paused local change")
    ok("pause_stops_uploads_and_resume_uses_the_same_selected_directory")
    assert.deepEqual(r.errors, [])
  } catch (e) {
    r.failure = e.message
    console.log("FAIL " + e.message)
    await p.screenshot({
      path:
        process.env.OCEAN_TEST_SCREENSHOT ||
        "/tmp/ocean-local-sync-check-failure.png"
    })
  } finally {
    try {
      await p.keyboard.press("Escape")
      await p
        .getByRole("button", {
          name: "Синхронизация с компьютером",
          exact: true
        })
        .click()
      const pause = p.getByRole("button", {
        name: "Приостановить",
        exact: true
      })
      if (await pause.count()) await pause.click()
    } catch {}
    try {
      await api("/auth/logout", "POST")
    } catch {}
    fs.writeFileSync(
      process.env.OCEAN_TEST_REPORT ||
        "/tmp/ocean-local-sync-check-result.json",
      JSON.stringify(r, null, 2)
    )
    await b.close()
    if (r.failure || r.errors.length) process.exitCode = 1
  }
})()
