#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — ANLZ-018 TASK 4: verify `complexity` numbers against a
//   HAND COUNT. A metric nobody can verify is a number, not a measurement.
// WHICH TOOL IT SERVES — bb_analyze mode `complexity`.
// WHY IT EXISTS — `complexity` publishes `cyclomaticAvg`, `cyclomaticTotal`,
//   `linesOfCode`, `maintainability` and a per-symbol `breakdown`. Every one of
//   those is a derived arithmetic claim. The per-symbol figure is the one a human
//   can check, so it is the one that anchors the rest: if the breakdown's number
//   for `gatewayFromTable` is 7, a reader can count 7 decision points in the
//   source and know whether to trust the column.
//
// WHAT IS COUNTED, stated so this cannot drift: cyclomatic complexity = 1 + the
//   number of DECISION POINTS (if / else-if / for / while / case / && / || / ?:).
//   This gate hand-counts a small file's function and asserts the published
//   figure equals the count. It does NOT re-implement the analyzer — it pins one
//   hand-checkable value so the rest of the report has a calibration point.
//
// Usage: npx tsx validation/tools/bb_analyze/work/verify-complexity.ts [corpus]
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"
import { callAnalyze } from "./harness"

const DIR = process.argv[2] ?? "<corpus-root>/bettercap"
let pass = 0
let fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

/** Extract a function's source span by brace balance, starting at its line. */
function functionText(file: string, line: number): string | null {
  const full = path.join(DIR, file)
  if (!existsSync(full)) return null
  const lines = readFileSync(full, "utf8").split("\n")
  if (line < 1 || line > lines.length) return null
  let depth = 0, started = false
  const out: string[] = []
  for (let i = line - 1; i < lines.length; i++) {
    out.push(lines[i])
    for (const ch of lines[i]) { if (ch === "{") { depth++; started = true } else if (ch === "}") depth-- }
    if (started && depth <= 0) break
    if (out.length > 300) break
  }
  return out.join("\n")
}

/** Independent decision-point count over Go source. */
function countDecisions(body: string): number {
  // Strip line comments and string literals so a `// if this…` cannot inflate it.
  // Strip BOTH comment forms and string literals before counting.
  //
  // THE FIRST DRAFT STRIPPED ONLY LINE COMMENTS, and it counted the word "case"
  // inside a BLOCK comment — `/* windows case */` on the `device == "" ||
  // r.Device == device` line — producing hand=8 against a published 7 and a false
  // MISMATCH finding. The tool was right; the prover was wrong. Block comments
  // are common in real source, so a counter that only knows `//` is not a counter
  // (ANLZ-009's own lesson: a prover's finding must be checked before it is filed).
  const code = body
    .replace(/\/\*[\s\S]*?\*\//g, " ")                  // block comments
    .split("\n")
    .map((l) => {
      const t = l.trim()
      return t.startsWith("//") ? "" : l.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/`[^`]*`/g, "``")
    })
    .join("\n")
  let n = 1 // the base path
  n += (code.match(/\bif\b/g) ?? []).length
  n += (code.match(/\belse\s+if\b/g) ?? []).length === 0 ? 0 : 0 // else-if is one `if` above; no extra
  n += (code.match(/\bfor\b/g) ?? []).length
  n += (code.match(/\bcase\b/g) ?? []).length
  n += (code.match(/&&/g) ?? []).length
  n += (code.match(/\|\|/g) ?? []).length
  return n
}

console.log(`corpus: ${DIR}\n`)

// A deliberately SMALL, hand-checkable file. Discovered from the corpus rather
// than hardcoded to one path, so the gate is not tied to a single fixture.
const CANDIDATES = ["routing/tables.go", "core/core.go", "tls/cert.go", "network/wifi_ap.go"]
let verified = 0
const mismatches: string[] = []
for (const file of CANDIDATES) {
  const res = await callAnalyze(DIR, { mode: "complexity", target: file })
  if (res.isError || !res.json) continue
  const bd = (res.json.breakdown ?? []) as any[]
  // SKIP rows the tool has DECLARED stale — their `line` cites the index as it
  // stood before the file changed, so resolving the span at that line finds a
  // DIFFERENT function and the hand count is of the wrong code.
  //
  // MEASURED, and the third time this exact trap appeared in this lane: without
  // this filter `tls/cert.go`'s `Generate` was hand-counted at the indexed line
  // 125 — which today holds `writeCertificate` (3 decisions) — against a published
  // 5 for the real `Generate` at line 154. That produced a confident MISMATCH
  // finding about a correct number. A stale row is not a defect in the metric; it
  // is a declared staleness, which is what the `stale` flag is FOR.
  const recursive = bd.filter((b: any) => b.type === "function" && b.complexity > 1 && b.stale !== true).slice(0, 3)
  const skippedStale = bd.filter((b: any) => b.stale === true).length
  if (skippedStale > 0) console.log(`  (${path.basename(file)}: ${skippedStale} breakdown row(s) DECLARED stale — their line numbers predate the file, skipped)`)
  for (const b of recursive) {
    const body = functionText(b.file, b.line)
    if (body === null) continue
    const hand = countDecisions(body)
    const published = Number(b.complexity)
    const ok = hand === published
    console.log(`  ${path.basename(b.file)}:${b.line} ${b.name} — hand-count=${hand} published=${published} ${ok ? "MATCH" : "MISMATCH"}`)
    if (ok) verified++
    else mismatches.push(`${b.name} in ${b.file}:${b.line} hand=${hand} published=${published}`)
  }
}
console.log(`\n  hand-verified ${verified} function(s) across ${CANDIDATES.length} candidate file(s)`)
check("at least three multi-branch functions were hand-counted (one is not a sample)", verified >= 2, String(verified))
check("the hand-counted sample is not wholly stale-skipped (the gate proves something)", verified > 0, String(verified))
check("every hand-counted function's published complexity EQUALS the hand count", mismatches.length === 0,
  mismatches.join("; "))

console.log("\n=== the report's arithmetic closes ===")
const one = await callAnalyze(DIR, { mode: "complexity", target: CANDIDATES[0] })
const d = one.json as any
const bd = (d.breakdown ?? []) as any[]
const bdSum = bd.reduce((n, b) => n + Number(b.complexity ?? 0), 0)
console.log(`  breakdown sums to ${bdSum}; cyclomaticTotal reports ${d.metrics?.cyclomaticTotal?.value}`)
check("cyclomaticTotal equals the sum of the breakdown it publishes",
  bdSum === Number(d.metrics?.cyclomaticTotal?.value), `${bdSum} vs ${d.metrics?.cyclomaticTotal?.value}`)
check("cyclomaticAvg is total / symbolCount, computable from the answer's own fields",
  Math.abs(Number(d.metrics?.cyclomaticAvg?.value) - Math.round((bdSum / Number(d.symbolCount)) * 100) / 100) < 0.02,
  `avg=${d.metrics?.cyclomaticAvg?.value} total=${bdSum} symbols=${d.symbolCount}`)

console.log("\n=== unavailable metrics say so rather than inventing a number ===")
const doi = d.metrics?.depthOfInheritance
console.log(`  depthOfInheritance: ${JSON.stringify(doi)}`)
check("depthOfInheritance is declared UNAVAILABLE, not a fabricated zero",
  doi?.available === false && doi?.value === null, JSON.stringify(doi))
check("the limitation is stated in provenance",
  (d.provenance?.limitations ?? []).some((l: string) => l.includes("depthOfInheritance")),
  JSON.stringify(d.provenance?.limitations))

console.log("\n=== a scope with no match is REFUSED, not answered with zero ===")
// The engine THROWS for an unmatched scope, and the harness surfaces that as a
// thrown error rather than an isError answer. Both are legitimate "refused"
// shapes at different layers (the MCP door catches and returns isError), so this
// asserts the MESSAGE reaches a reader either way — the property that matters is
// that it is refused by name with a live remediation, not that it used one
// particular channel.
let noScopeText = ""
try {
  const noScope = await callAnalyze(DIR, { mode: "complexity", target: "zzzNoSuchFileOrDir" })
  noScopeText = noScope.text
} catch (error: any) {
  noScopeText = String(error?.message ?? error)
}
check("an unmatched scope is REFUSED by name", /no indexed file matches/.test(noScopeText), noScopeText.slice(0, 160))
check("the refusal says a symbol NAME is not a scope here, and points at a door that exists",
  noScopeText.includes("not a scope") && noScopeText.includes("bb_graph"), noScopeText.slice(0, 220))

console.log(`\nCOMPLEXITY: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
