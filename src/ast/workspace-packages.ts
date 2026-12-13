/**
 * WORKSPACE PACKAGES — the project's OWN package names, read from its OWN declaration.
 *
 * ## The defect this closes (JavaScript lane, 2026-12-13)
 *
 * React is a monorepo. Its source imports its own packages by name:
 *
 *     import {unstable_scheduleCallback} from 'scheduler'
 *     import ReactDOM from 'react-dom/server'
 *     import {enableSuspenseCallback} from 'shared/ReactFeatureFlags'
 *
 * Those are INTERNAL imports. Node/bundler resolution maps them through the workspace
 * declaration (`package.json#workspaces`), not through relative-path algebra. The import
 * resolver had no such rule, so every one of them either fell through to "package scope"
 * (read as an npm dependency) or was left unresolved depending on the gate.
 *
 * MEASURED on `.tmp-js-lane/bb-js-clean` (react @ 6ff2574, 310,353 js-family edges): of the
 * 6,368 colon-form unresolved `imports` rows,
 *
 *     specifier is a React WORKSPACE PACKAGE                     1,611  (25.3%)
 *     relative (./ ../)                                          1,851  (29.1%)
 *     slash-bearing AND a workspace path                         2,809  (44.1%)
 *     GENUINELY BARE EXTERNAL PACKAGE                               58  ( 0.9%)
 *
 * 2,809 of the 2,848 slash-bearing non-relative specifiers (98.6%) begin with a directory
 * that a workspace member declares. The "declared externality" reading of this population
 * was wrong by a factor of 80.
 *
 * ## Why the names must come from the DECLARATION and never from a list
 *
 * A hardcoded `["react", "scheduler", "react-dom", …]` would resolve React perfectly and be
 * WRONG on every other corpus — it would also claim `react` as internal in a project that
 * merely DEPENDS on react. The declaration is the only evidence that distinguishes "our own
 * package" from "an npm dependency with the same name", and it is the same evidence npm,
 * yarn and pnpm use.
 *
 * Read from, in order:
 *   1. `package.json#workspaces`      — array form, or `{ packages: [...] }`
 *   2. `pnpm-workspace.yaml`          — `packages:` list
 *
 * Glob patterns are expanded ONE level for the `*` form (`packages/*`), which is what these
 * managers expand for that pattern. A deeper pattern (`packages/*\/nested`) contributes
 * nothing rather than being guessed at: a wrong expansion would bind an edge to a file the
 * specifier does not name.
 *
 * A member's name comes from its own `package.json#name`, so the mapping is by PACKAGE NAME
 * (what the code writes) and not by directory name (which can differ — `packages/shared`
 * is named `shared`, and a scoped member would be `@scope/name`).
 */

import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

export interface WorkspacePackage {
  /** The `name` its own package.json declares — what import specifiers use. */
  name: string
  /** Project-relative directory of the member, e.g. `packages/react-dom`. */
  directory: string
}

/** One process-wide read per project root, like the TS lane's own cache. */
const cache = new Map<string, WorkspacePackage[]>()

const norm = (p: string): string => p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "")

/**
 * The `packages:` list from `pnpm-workspace.yaml`.
 *
 * Deliberately a narrow reader: this is a YAML file but the field is a flat list of
 * strings, and pulling in a YAML parser for it would be a dependency for ten lines. A line
 * that is not `- <string>` under `packages:` is ignored, which fails CLOSED (fewer packages
 * declared means fewer internal claims, never more).
 */
function readPnpmWorkspacePatterns(projectRoot: string): string[] {
  const file = join(projectRoot, "pnpm-workspace.yaml")
  if (!existsSync(file)) return []
  let text: string
  try { text = readFileSync(file, "utf8") } catch { return [] }
  const out: string[] = []
  let inPackages = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trimEnd()
    if (!line.trim()) continue
    if (/^packages\s*:/.test(line)) { inPackages = true; continue }
    if (inPackages) {
      if (/^\S/.test(line) && !line.trimStart().startsWith("-")) { inPackages = false; continue }
      const m = /^\s*-\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line)
      if (m?.[1]) out.push(m[1])
    }
  }
  return out
}

/** The `workspaces` field from the root `package.json`, both spellings. */
function readNpmWorkspacePatterns(projectRoot: string): string[] {
  const file = join(projectRoot, "package.json")
  if (!existsSync(file)) return []
  let pkg: any
  try { pkg = JSON.parse(readFileSync(file, "utf8")) } catch { return [] }
  const ws = pkg?.workspaces
  if (Array.isArray(ws)) return ws.filter((w: unknown): w is string => typeof w === "string")
  if (Array.isArray(ws?.packages)) return ws.packages.filter((w: unknown): w is string => typeof w === "string")
  return []
}

/** Read one member's own `name`, and its project-relative directory. */
function readMember(projectRoot: string, dirRel: string): WorkspacePackage | null {
  const manifest = join(projectRoot, dirRel, "package.json")
  if (!existsSync(manifest)) return null
  try {
    const j = JSON.parse(readFileSync(manifest, "utf8"))
    const name = typeof j?.name === "string" ? j.name.trim() : ""
    if (!name) return null
    return { name, directory: norm(dirRel) }
  } catch {
    return null
  }
}

/**
 * Every workspace member the project's OWN declaration names, with its directory.
 *
 * Returns `[]` when the project declares no workspaces — which is the common case and is
 * the SAFE direction: no declaration means no specifier is claimed as internal by this
 * route, so nothing is bound on a guess.
 */
export function loadWorkspacePackages(
  projectRoot: string,
  deps: {
    exists?: (p: string) => boolean
    readDir?: (p: string) => Array<{ name: string; isDirectory: () => boolean }>
  } = {},
): WorkspacePackage[] {
  if (!projectRoot) return []
  const cached = cache.get(projectRoot)
  if (cached !== undefined) return cached

  const exists = deps.exists ?? existsSync
  const readDir = deps.readDir ?? ((p: string) => readdirSync(p, { withFileTypes: true }))

  const patterns = [...readNpmWorkspacePatterns(projectRoot), ...readPnpmWorkspacePatterns(projectRoot)]
  const out: WorkspacePackage[] = []
  const seenDir = new Set<string>()

  const add = (dirRel: string): void => {
    const d = norm(dirRel)
    if (!d || seenDir.has(d)) return
    seenDir.add(d)
    const member = readMember(projectRoot, d)
    if (member) out.push(member)
  }

  for (const pattern of patterns) {
    const p = norm(String(pattern))
    if (!p) continue
    const star = p.indexOf("*")
    if (star < 0) { add(p); continue }
    // `packages/*` — expand ONE level. Anything deeper contributes nothing (see the header).
    const parentRel = p.slice(0, p.lastIndexOf("/"))
    const parentAbs = join(projectRoot, parentRel)
    if (!exists(parentAbs)) continue
    let entries: Array<{ name: string; isDirectory: () => boolean }>
    try { entries = readDir(parentAbs) as any } catch { continue }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      add(parentRel ? `${parentRel}/${e.name}` : e.name)
    }
  }

  cache.set(projectRoot, out)
  return out
}

/** Test seam: drop the memo so a caller can re-read after a manifest changes. */
export function clearWorkspacePackageCache(): void {
  cache.clear()
}

/**
 * The workspace member a bare import specifier names, or `null`.
 *
 * A specifier names a member when it EQUALS a member name (`scheduler`) or when it is that
 * name followed by a subpath (`react-dom/server`). Scoped names are handled by comparing
 * the first two segments (`@scope/name`).
 *
 * Returns the member and the SUBPATH the specifier adds, so the caller can build the target
 * path as `<member.directory>/<subpath>` and still probe extensions through `candidatePaths`.
 */
export function workspaceMemberForSpecifier(
  specifier: string,
  members: readonly WorkspacePackage[],
): { member: WorkspacePackage; subpath: string } | null {
  if (!specifier || specifier.startsWith(".") || specifier.startsWith("/")) return null
  const spec = specifier.replace(/^node:/, "")
  if (!spec || spec.startsWith("node:")) return null
  // Longest name first, so `react-dom` is not shadowed by a member literally named `react`.
  let best: WorkspacePackage | null = null
  for (const m of members) {
    if (spec === m.name || spec.startsWith(m.name + "/")) {
      if (!best || m.name.length > best.name.length) best = m
    }
  }
  if (!best) return null
  const subpath = spec.slice(best.name.length).replace(/^\//, "")
  return { member: best, subpath }
}
