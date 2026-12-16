// Author: Muhammad Ishaq Khan
//
// SOLIDITY REMAPPINGS — the import prefix table that `solc` / `forge` apply BEFORE they look for a
// file, and that this analyzer did not apply at all.
//
// ─────────────────────────────────────────────────────────────────────────────
// THE DEFECT THIS EXISTS FOR
// ─────────────────────────────────────────────────────────────────────────────
//
// Foundry resolves `import "@openzeppelin/contracts/utils/Strings.sol"` through the project's own
// `remappings.txt` (`@openzeppelin/contracts/=contracts/`), so the specifier NAMES
// `<root>/contracts/utils/Strings.sol` — a file that exists. The analyzer instead handed the raw
// specifier to `fileClaimForTarget`, which looks for a file literally called
// `@openzeppelin/contracts/utils/Strings.sol`; it does not exist, so the row got
// `sourcePathClaim` and `solidity-external-declaration.ts` promoted it to EXTERNAL with
// `solidity-import-path-outside-corpus`.
//
// MEASURED on `<corpus-root>/bb_tests/repositories/solidity` (367 `.sol` files): **73** `imports`
// rows carry a remapped specifier, **all 73** were misclassified external, and the control — the same
// target files imported RELATIVELY (`./Strings.sol`) — binds 798/798. So the whole wrongness is one
// class: an unapplied remapping table.
//
// ─────────────────────────────────────────────────────────────────────────────
// WHERE THIS LIVES, AND WHY IT IS THE ANALYZER
// ─────────────────────────────────────────────────────────────────────────────
//
// `src/ast/import-resolution.ts` binds, but it plans from the STORE and its own contract says
// "Pure: no DB, no I/O" — `ImportResolutionIndex` carries no project root and no filesystem, so it
// cannot read a table from a corpus directory and must not start. The analyzer is handed
// `filePath` and `context.projectRoot`, so it can find the corpus root (the nearest ancestor
// directory holding `remappings.txt` or `foundry.toml`) and rewrite the specifier BEFORE the
// existence test. That is also the order solc itself uses: the remapping is part of what the
// specifier means, not a fallback after it fails.
//
// The table is READ FROM DISK AND CACHED PER ROOT, because a 367-file corpus asks the same question
// once per import row and re-reading the file per row is the only cost this could add.

import { existsSync, readFileSync } from "node:fs"
import * as path from "node:path"

/** One `prefix -> target` rule, with the trailing slash normalisation already folded in. */
export interface SolidityRemapping {
  /** The prefix as written, trailing slash preserved (`@openzeppelin/contracts/`, `forge-std`). */
  readonly prefix: string
  /** The replacement, POSIX, with no trailing slash. */
  readonly target: string
}

const REMAPPINGS_FILE = "remappings.txt"
const FOUNDRY_FILE = "foundry.toml"

/** A remapping table read from one corpus root. `rules` is longest-prefix-first. */
export interface SolidityRemappingTable {
  /** The corpus root the table was read from, absolute. */
  readonly root: string
  /** Where the rules came from — `remappings.txt`, `foundry.toml`, or both. */
  readonly sources: readonly string[]
  /** Longest prefix first, so the most specific rule wins (as solc does). */
  readonly rules: readonly SolidityRemapping[]
}

/** Cache keyed by the DIRECTORY the table was found in (not by the file that asked). */
const CACHE = new Map<string, SolidityRemappingTable | null>()

const toPosix = (p: string): string => p.split(path.sep).join("/")

/** Split text into lines on `\n`, dropping a trailing `\r` per line. A char scan (R1). */
function splitLines(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text.charCodeAt(i) === 10) {
      const end = i > start && text.charCodeAt(i - 1) === 13 ? i - 1 : i
      out.push(text.slice(start, end))
      start = i + 1
    }
  }
  return out
}

/** Strip a trailing slash and a leading `./`; keep the rest verbatim. */
function normaliseTarget(raw: string): string {
  let t = raw.trim()
  while (t.startsWith("./")) t = t.slice(2)
  while (t.endsWith("/")) t = t.slice(0, -1)
  return toPosix(t)
}

/**
 * Parse one `prefix=target` line. Foundry allows `prefix=target` with optional surrounding space
 * and `#`/`//` comments; a line without `=` is not a rule and is dropped rather than guessed at.
 *
 * The comment strip is a character scan, not a regex: R1 forbids a regex deciding a name/fact, and
 * these helpers are outside the `real-*-analyzer.ts` files the regex census scans, so a literal here
 * would be invisible to the gate (measured 2026-12-15: 5 literals sat in this file unseen).
 */
function parseLine(line: string): SolidityRemapping | null {
  // Drop an unquoted `//` or `#` comment: the first occurrence of either marker starts it.
  let cut = line.length
  const hashAt = line.indexOf("#")
  const slashAt = line.indexOf("//")
  if (hashAt >= 0 && hashAt < cut) cut = hashAt
  if (slashAt >= 0 && slashAt < cut) cut = slashAt
  let withoutComment = line.slice(0, cut)
  // Trim ASCII whitespace at both ends (String.prototype.trim does it; kept explicit for clarity).
  withoutComment = withoutComment.trim()
  if (withoutComment.length === 0) return null
  const eq = withoutComment.indexOf("=")
  if (eq <= 0) return null
  const prefix = withoutComment.slice(0, eq).trim()
  const target = normaliseTarget(withoutComment.slice(eq + 1))
  if (prefix.length === 0 || target.length === 0) return null
  return { prefix, target }
}

/** The `remappings = [...]` array out of `foundry.toml`, in pure String (no toml dependency). */
function remappingsFromFoundryToml(text: string): SolidityRemapping[] {
  const out: SolidityRemapping[] = []
  // The array may span lines. Find each `remappings` token, then the `=` and its `[ ... ]` body.
  const key = "remappings"
  let from = 0
  for (;;) {
    const at = text.indexOf(key, from)
    if (at < 0) break
    from = at + key.length
    // Only a whole-word key counts (`remappings = [` / `remappings=[`), and only if `=` follows.
    const prev = at === 0 ? -1 : text.charCodeAt(at - 1)
    const isIdentChar =
      (prev >= 48 && prev <= 57) || (prev >= 65 && prev <= 90) || (prev >= 97 && prev <= 122) || prev === 95
    if (isIdentChar) continue
    let i = from
    while (i < text.length && (text[i] === " " || text[i] === "\t")) i++
    if (text[i] !== "=") continue
    i++
    while (i < text.length && text[i] !== "[") i++
    if (i >= text.length) continue
    const open = i
    const close = text.indexOf("]", open + 1)
    if (close < 0) break
    const body = text.slice(open + 1, close)
    from = close + 1
    // Quoted strings in the array: scan for each quote, collect up to the matching quote.
    let q = 0
    while (q < body.length) {
      const ch = body[q]!
      if (ch === '"' || ch === "'") {
        const end = body.indexOf(ch, q + 1)
        if (end < 0) break
        const rule = parseLine(body.slice(q + 1, end))
        if (rule) out.push(rule)
        q = end + 1
        continue
      }
      q++
    }
  }
  return out
}

/** Build (and sort) a table from the raw rules, longest prefix first. */
function buildTable(root: string, sources: string[], rules: SolidityRemapping[]): SolidityRemappingTable {
  // A duplicate prefix keeps the LAST one written, which is what solc's later-wins ordering means.
  const byPrefix = new Map<string, SolidityRemapping>()
  for (const r of rules) byPrefix.set(r.prefix, r)
  const sorted = [...byPrefix.values()].sort((a, b) => b.prefix.length - a.prefix.length)
  return { root, sources, rules: sorted }
}

/** Read the remapping table of one corpus root. Returns null when the root declares none. */
export function readSolidityRemappings(root: string): SolidityRemappingTable | null {
  const abs = path.resolve(root)
  const cached = CACHE.get(abs)
  if (cached !== undefined) return cached

  const sources: string[] = []
  const rules: SolidityRemapping[] = []

  const txt = path.join(abs, REMAPPINGS_FILE)
  if (existsSync(txt)) {
    try {
      for (const line of splitLines(readFileSync(txt, "utf8"))) {
        const rule = parseLine(line)
        if (rule) rules.push(rule)
      }
      sources.push(REMAPPINGS_FILE)
    } catch {
      /* unreadable is the same as absent for this table */
    }
  }

  const toml = path.join(abs, FOUNDRY_FILE)
  if (existsSync(toml)) {
    try {
      const fromToml = remappingsFromFoundryToml(readFileSync(toml, "utf8"))
      if (fromToml.length > 0) {
        rules.push(...fromToml)
        sources.push(FOUNDRY_FILE)
      }
    } catch {
      /* optional: never a blocking source */
    }
  }

  const table = rules.length > 0 ? buildTable(abs, sources, rules) : null
  CACHE.set(abs, table)
  return table
}

/**
 * The corpus root for a file: the nearest ancestor that declares remappings, or null.
 *
 * Walks UP from the importing file's own directory, so an import deep inside `test/` still sees the
 * root's table. Bounded by the filesystem root and by the caller's `projectRoot` when one is given —
 * a table above the project being indexed is not this project's table.
 */
export function findSolidityRemappingRoot(filePath: string, projectRoot?: string): string | null {
  const stopAt = projectRoot && projectRoot.length > 0 ? path.resolve(projectRoot) : null
  let dir = path.dirname(path.resolve(filePath))
  for (;;) {
    if (existsSync(path.join(dir, REMAPPINGS_FILE)) || existsSync(path.join(dir, FOUNDRY_FILE))) {
      const table = readSolidityRemappings(dir)
      if (table !== null) return dir
    }
    if (stopAt !== null && path.resolve(dir) === stopAt) return null
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/**
 * The path a specifier names ONCE THE TABLE IS APPLIED, or null when no rule matches.
 *
 * Rules are applied to the specifier AS WRITTEN (solc's own order: the longest matching prefix wins,
 * the target replaces it, the remainder is appended verbatim). A RELATIVE specifier (`./x.sol`,
 * `../x.sol`) is never remapped — solc does not remap it either, and rewriting one would relocate a
 * path the source already located.
 */
export function applySolidityRemapping(specifier: string, table: SolidityRemappingTable | null): string | null {
  if (table === null) return null
  const s = specifier.trim()
  if (s.length === 0) return null
  if (s.startsWith("./") || s.startsWith("../") || s.startsWith("/")) return null
  for (const rule of table.rules) {
    if (!s.startsWith(rule.prefix)) continue
    const rest = s.slice(rule.prefix.length)
    // `prefix/target` in the file: the remainder already begins after the prefix's own slash.
    const remainder = rest.startsWith("/") ? rest.slice(1) : rest
    const joined = remainder.length === 0 ? rule.target : `${rule.target}/${remainder}`
    return toPosix(joined)
  }
  return null
}

/** Test-only: drop the cache so a falsifier can rebuild a table after editing a fixture corpus. */
export function clearSolidityRemappingCache(): void {
  CACHE.clear()
}
