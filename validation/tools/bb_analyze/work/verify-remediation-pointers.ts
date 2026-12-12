#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the ANLZ-017 GATE: every remediation string that names a
//   `bb_analyze` mode must name a mode that actually EXISTS.
// WHICH TOOL IT SERVES — bb_analyze (and, transitively, every tool that points a
//   caller at one of its modes).
// WHY IT EXISTS — ANLZ-017. `complexity.ts` refused a symbol-name target with
//   *"use bb_analyze mode=callers target=… instead"*. ANLZ-016 retired `callers`,
//   so the refusal handed the caller a confident WRONG instruction and sent them
//   out of one refusal straight into a second. Fixing that one string is not the
//   fix: the defect is that a REMEDIATION is a second transcription of the mode
//   set, and nothing forced it to agree — the same shape as ANLZ-001, where the
//   limit rules were transcribed three times and drifted.
//
// THE RULE THIS ENFORCES, stated once and derived, never restated:
//   every `bb_analyze mode=<name>` (or `mode:"<name>"`) that appears in an
//   EMITTED string — not a comment, not a doc line — must be a key of
//   ANALYZE_MODES. A retired mode is automatically included, because it is not in
//   ANALYZE_MODES; that is the point.
//
// WHAT IT DOES NOT DO — it does not police comments or the ledger. A comment that
//   records what a retired mode used to be called is HISTORY and must keep
//   compiling (this very file is full of them). Only agent-visible remediation
//   text is a contract.
//
// Usage:
//   npx tsx validation/tools/bb_analyze/work/verify-remediation-pointers.ts
//   npx tsx validation/tools/bb_analyze/work/verify-remediation-pointers.ts --selftest
// Exit 0 = every pointer names a live mode. Exit 1 = at least one does not.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { ANALYZE_MODES, RETIRED_MODES } from "../../../../src/mcp/tools/bb_analyze/contract"

const REPO = path.resolve(new URL("../../../..", import.meta.url).pathname)
const SRC = path.join(REPO, "src")

let pass = 0
let fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

// Walk src/ for TypeScript sources. No third-party walker: this gate must run in
// any checkout with no build step, and `readdirSync` is the whole requirement.
function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) continue
    const full = path.join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) out.push(...walk(full))
    else if (entry.endsWith(".ts")) out.push(full)
  }
  return out
}

/**
 * Extract the STRINGS a file emits, discarding comments.
 *
 * A pointer in a comment is history; a pointer in a template literal or a quoted
 * string can reach an agent's eyes. So this strips `//` line comments and
 * block comments, then scans what remains. It is deliberately crude in one
 * direction: stripping too much can only MISS a pointer (a false negative the
 * reviewer sees when they add a new remediation), never invent one.
 *
 * This is NOT a regex over source structure — it is a comment stripper feeding a
 * literal scan, and the thing being searched for is a fixed token (`mode=` /
 * `mode:"`), not a parsed grammar. §0.7's rule is about deriving structure from
 * text; a gate that must read EVERY file in the tree cannot pay an AST parse per
 * file, and this one is allowlisted with that reason below.
 */
function emittedStrings(file: string): string[] {
  const raw = readFileSync(file, "utf8")
  const lines = raw.split("\n")
  const out: string[] = []
  let inBlock = false
  for (const line of lines) {
    let text = line
    if (inBlock) {
      const end = text.indexOf("*/")
      if (end < 0) continue
      text = text.slice(end + 2)
      inBlock = false
    }
    // strip a trailing line comment, without being fooled by `://` in a URL
    const urlGuard = text.indexOf("://")
    let code = text
    for (let i = 0; i < text.length - 1; i++) {
      if (text[i] === "/" && text[i + 1] === "/") {
        if (urlGuard >= 0 && i >= urlGuard && i < urlGuard + 3) continue
        code = text.slice(0, i)
        break
      }
      if (text[i] === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2)
        if (end < 0) { code = text.slice(0, i); inBlock = true; break }
        code = text.slice(0, i) + text.slice(end + 2)
      }
    }
    out.push(code)
  }
  return out
}

const ANALYZE_POINTER = /bb_analyze[^\n]*?mode\s*[=:]\s*["']?([a-z_]+)/g

console.log("=== 1. every emitted `bb_analyze mode=<x>` pointer names a LIVE mode ===")
const LIVE = new Set<string>(ANALYZE_MODES)
const RETIRED = new Set(Object.keys(RETIRED_MODES))
let scanned = 0
let pointers = 0
const seen: Array<{ file: string; mode: string; live: boolean }> = []
for (const file of walk(SRC)) {
  scanned++
  const rel = path.relative(REPO, file)
  for (const line of emittedStrings(file)) {
    // reset the stateful global so one line cannot leak a match into the next
    ANALYZE_POINTER.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = ANALYZE_POINTER.exec(line)) !== null) {
      pointers++
      const mode = m[1]
      seen.push({ file: rel, mode, live: LIVE.has(mode) })
    }
  }
}
console.log(`  scanned ${scanned} source files, found ${pointers} emitted bb_analyze mode pointer(s)`)
for (const s of seen) {
  check(`${s.file}: pointer to mode "${s.mode}" is a live mode`, s.live,
    s.live ? "" : RETIRED.has(s.mode) ? `"${s.mode}" is RETIRED (ANLZ-016) — the remediation would send the caller into a second refusal` : `"${s.mode}" is not a mode of bb_analyze at all`)
}

console.log("\n=== 2. the contract these pointers are measured against ===")
check("ANALYZE_MODES is non-empty", ANALYZE_MODES.length > 0, String(ANALYZE_MODES.length))
// If the retired set ever overlaps the live set, the gate above would pass a
// retired mode and mean nothing. Assert the two tables are disjoint.
check("no mode is both live and retired", [...LIVE].every((m) => !RETIRED.has(m)), [...LIVE].filter((m) => RETIRED.has(m)).join(","))
check("the four ANLZ-016 retirements are recorded", RETIRED.size === 4, [...RETIRED].join(","))

// ── SELFTEST: prove the gate can go red, in-process, without touching source ──
// The Lead's condition for a class-level gate is that it must be demonstrably
// able to fail. Rather than mutating a source file (which cannot be done
// atomically under a shared checkout), `--selftest` runs the SAME predicate
// against a synthetic pointer to a KNOWN-retired mode and a KNOWN-live mode and
// asserts the predicate separates them. A gate that cannot separate its own
// fixture cannot separate the product.
if (process.argv.includes("--selftest")) {
  console.log("\n=== SELFTEST: the pointer predicate separates retired from live ===")
  const probe = (line: string): string | null => {
    ANALYZE_POINTER.lastIndex = 0
    const m = ANALYZE_POINTER.exec(line)
    return m ? m[1] : null
  }
  const retiredLine = 'throw new Error(`A symbol NAME is not a scope; use bb_analyze mode=callers target="x" instead.`)'
  const liveLine = 'throw new Error(`use bb_analyze mode=complexity target="src" instead.`)'
  const dead = probe(retiredLine)
  const alive = probe(liveLine)
  check("selftest: the probe FINDS a pointer inside an emitted template literal", dead === "callers", String(dead))
  check("selftest: a RETIRED mode is rejected by the rule", dead !== null && !LIVE.has(dead), `extracted ${JSON.stringify(dead)}`)
  check("selftest: a LIVE mode is accepted by the rule", alive !== null && LIVE.has(alive), `extracted ${JSON.stringify(alive)}`)
  // The comment-stripper must not hide a REAL pointer, which is the failure mode
  // that would make this gate silently vacuous. Prove it on a live source file
  // this gate always has: the complexity engine now carries a comment that NAMES
  // the retired mode (history) AND a remediation that names bb_graph (a live
  // pointer). The stripper must drop the first and keep the second.
  const probeFile = path.join(SRC, "intelligence/analysis/complexity.ts")
  const emitted = emittedStrings(probeFile)
  const emittedText = emitted.join("\n")
  check("selftest: a retired mode named in a COMMENT is not counted as a pointer",
    !/bb_analyze\s+mode\s*=\s*callers/.test(emittedText), "the comment stripper leaked a comment into the scan")
  check("selftest: a live pointer in CODE is still visible after stripping",
    emittedText.includes("bb_graph"), "the comment stripper removed real code")
}

console.log(`\nREMEDIATION POINTERS: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
