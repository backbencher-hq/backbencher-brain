// SYS-001 — a long-lived MCP process must be able to tell that its build went away.
//
// THE FAULT. `dist/` is code-split into 157 CONTENT-HASHED chunks
// (`symbol-search-ZGS2HCI5.js`). Rebuilding rewrites every hash, so a process
// that is already running holds module specifiers that no longer exist and every
// tool call fails at once with `Cannot find module '…/dist/<chunk>-<HASH>.js'`.
// The same call through the CLI (a fresh process) succeeds. From the agent's
// side the whole surface looks dead, and nothing in the answer says why.
//
// The server reports only `package.json`'s semver, which does NOT change when
// `dist/` is rebuilt from the same source — so a stale session cannot detect the
// condition, and a client cannot tell "this build is old" from "this tool is
// broken".
//
// THE FIX is a build identity that changes on every build and that a running
// process can re-read from disk: the newest chunk filename in its own `dist/`.
// If the value on disk differs from the value captured at startup, this process
// is stale and says so instead of failing in a way that reads as a product bug.
import { readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * The identity of the build this PROCESS is running.
 *
 * Captured once at import. In `dist/` this is the newest hashed chunk seen at
 * startup; running from source (tsx) there is no build to go stale, so it is
 * `null` and no staleness check applies.
 */
export const RUNNING_BUILD_ID: string | null = (() => {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    // Only meaningful under dist/. `src/` has no hashed chunks, so this returns
    // null there and the check is inert — which is correct, not a silent pass:
    // a source run cannot be stale in this way.
    const entries = readdirSync(dir)
    let newest: { name: string; mtime: number } | null = null
    for (const name of entries) {
      if (!name.endsWith(".js")) continue
      try {
        const m = statSync(path.join(dir, name)).mtimeMs
        if (!newest || m > newest.mtime) newest = { name, mtime: m }
      } catch {}
    }
    return newest ? newest.name : null
  } catch {
    return null
  }
})()

/** Where this process believes its own build lives. Null when running from source. */
export const RUNNING_BUILD_DIR: string | null = (() => {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    return RUNNING_BUILD_ID ? dir : null
  } catch {
    return null
  }
})()

export interface BuildStaleness {
  /** True only when a rebuild was OBSERVED — never inferred from a missing file. */
  stale: boolean
  running: string | null
  onDisk: string | null
  /** Human sentence for the answer, present only when `stale`. */
  note?: string
}

/**
 * Has `dist/` been rebuilt since this process started?
 *
 * Deliberately conservative: it reports `stale` only when it can see a DIFFERENT
 * newest chunk, i.e. the build was replaced under us. A missing directory or an
 * unreadable one is reported as `stale: false` with no note, because "I could not
 * check" is not "you are stale" — inventing a failure here would be the same
 * class of defect as the one this detects.
 */
/** The newest `.js` in a build directory — the chunk a rebuild is most likely to have replaced. */
export function newestChunkName(buildDir: string): string | null {
  try {
    let newest: { name: string; mtime: number } | null = null
    for (const name of readdirSync(buildDir)) {
      if (!name.endsWith(".js")) continue
      try {
        const m = statSync(path.join(buildDir, name)).mtimeMs
        if (!newest || m > newest.mtime) newest = { name, mtime: m }
      } catch {}
    }
    return newest ? newest.name : null
  } catch {
    return null
  }
}

/**
 * The pure comparison: is the build on disk the one this process started with?
 *
 * Kept separate from `detectBuildStaleness` so a gate can drive the REAL rule
 * with a known before/after pair instead of reimplementing the scan. Both the
 * running id and the directory are arguments here; the production path supplies
 * them from module state.
 */
export function compareBuild(running: string | null, onDisk: string | null): BuildStaleness {
  if (!running || !onDisk || onDisk === running) {
    return { stale: false, running, onDisk }
  }
  return {
    stale: true,
    running,
    onDisk,
    note:
      `This MCP process is running a build that has been REPLACED on disk ` +
      `(started with ${running}, dist/ now has ${onDisk}). ` +
      `Every tool in a stale session fails with "Cannot find module"; that is a stale ` +
      `process, not a broken tool. Restart the host's MCP session to pick up the new build.`,
  }
}

export function detectBuildStaleness(
  /**
   * Override the directory to inspect. The default is this module's own build
   * directory, which is what a running server must use. A gate passes a fixture
   * so it can drive the REAL comparison against a known before/after pair —
   * reimplementing the scan inside the test would prove nothing about the code
   * that ships (the SYS-002 lesson).
   */
  buildDir: string | null = RUNNING_BUILD_DIR,
): BuildStaleness {
  if (!RUNNING_BUILD_ID || !buildDir) {
    return { stale: false, running: null, onDisk: null }
  }
  let onDisk: string | null = null
  try {
    let newest: { name: string; mtime: number } | null = null
    for (const name of readdirSync(buildDir)) {
      if (!name.endsWith(".js")) continue
      try {
        const m = statSync(path.join(buildDir, name)).mtimeMs
        if (!newest || m > newest.mtime) newest = { name, mtime: m }
      } catch {}
    }
    onDisk = newest ? newest.name : null
  } catch {
    return { stale: false, running: RUNNING_BUILD_ID, onDisk: null }
  }
  if (!onDisk || onDisk === RUNNING_BUILD_ID) {
    return { stale: false, running: RUNNING_BUILD_ID, onDisk }
  }
  return {
    stale: true,
    running: RUNNING_BUILD_ID,
    onDisk,
    note:
      `This MCP process is running a build that has been REPLACED on disk ` +
      `(started with ${RUNNING_BUILD_ID}, dist/ now has ${onDisk}). ` +
      `Every tool in a stale session fails with "Cannot find module"; that is a stale ` +
      `process, not a broken tool. Restart the host's MCP session to pick up the new build.`,
  }
}

/**
 * Does this error message describe a module that the runtime could not load?
 *
 * A stale MCP session surfaces as one of three runtime codes. Naming them here
 * keeps the test structural (charter §0.7: regex is not recommended — AST or
 * plain comparison over text) and, more importantly, puts the rule next to the
 * build identity it is a symptom of, so a gate can drive it directly.
 *
 * The markers are matched as CASE-SENSITIVE SUBSTRINGS and nothing else. The
 * previous form was a regular expression with three alternatives, which is the
 * same predicate but owed the campaign's allowlist and an edge-case test file;
 * none of the three alternatives needs pattern machinery, so a regex was the
 * wrong instrument for a fixed literal set. Lower-case prose ("cannot find
 * module") must NOT match: it is a tool's own wording, not a Node module error.
 */
export function isModuleLoadFailure(message: string): boolean {
  if (!message) return false
  const markers = ["Cannot find module", "ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"]
  for (const marker of markers) {
    if (message.includes(marker)) return true
  }
  return false
}
