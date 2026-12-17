#!/usr/bin/env node
// build-lock.mjs — cross-platform launcher for script/build-lock.sh.
//
// WHY THIS EXISTS (CI defect): `package.json` wires `prebuild`/`postbuild` to
// `./script/build-lock.sh build-start|build-end`. On POSIX that works; on
// Windows, npm runs scripts through cmd.exe, which cannot execute a `#!/usr/bin/env bash`
// script directly, so `npm run build` failed in the `os-matrix.yml` windows-latest
// leg at `prebuild` before tsup ever ran — the E7 cross-platform job never reached
// its own test step.
//
// The guard itself (script/build-lock.sh) is a local fleet-indexing safety net:
// it waits while any index holds `.fleet-index.lock` or a per-store lock so a
// rebuild cannot delete dist/ chunks under a running process. A CI runner has no
// fleet indexers and no `.tmp-*` stores, so on a platform without a usable bash
// the honest behaviour is to SKIP the guard and say so, never to fail the build
// for a missing shell.
//
// On POSIX (and on Windows where Git Bash is on PATH) this simply execs the
// script with inherited stdio, preserving its exit code exactly.

import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, "build-lock.sh")
const action = process.argv[2] ?? "build-start"

if (!existsSync(script)) {
  console.error(`build-lock: ${script} is missing`)
  process.exit(2)
}

const isWindows = process.platform === "win32"
const candidates = isWindows ? ["bash.exe", "bash", "C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files\\Git\\usr\\bin\\bash.exe"] : ["bash"]

let ran = false
let spawnError = null
for (const shell of candidates) {
  const res = spawnSync(shell, [script, action], { stdio: "inherit" })
  if (res.error && (res.error.code === "ENOENT" || res.error.code === "EACCES")) {
    spawnError = res.error
    continue
  }
  ran = true
  // Forward the child's exact status (a signal death becomes 128 + signal number).
  if (res.status !== null) process.exit(res.status)
  process.exit(res.signal ? 128 : 1)
}

if (!ran) {
  if (isWindows) {
    // No POSIX shell available on this host: the fleet lock guard does not apply
    // to a build that cannot be racing a local indexer here.
    console.log(`build-lock: no bash found on this Windows host — skipping the fleet-lock guard (${action})`)
    process.exit(0)
  }
  console.error(`build-lock: could not launch bash for ${script}: ${spawnError?.message ?? "unknown error"}`)
  process.exit(2)
}
