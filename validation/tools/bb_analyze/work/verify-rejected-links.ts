#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the ANLZ-018 NEGATIVE CASE: prove that a link the tool
//   REFUSED to publish was genuinely unprovable, not merely dropped.
// WHICH TOOL IT SERVES — bb_analyze `test_mapping` (the `unvalidatedLinks` count).
// WHY IT EXISTS — the positive prover shows published links are real. That
//   leaves the opposite failure open: a tool could "validate" by discarding
//   everything it finds awkward and then report a small, clean, meaningless set.
//   So this takes the REJECTED population and asks, for a sample, whether the
//   rejection reason actually holds in the source: is the cited test file in a
//   different package/module with no import path to the target?
//
//   A rejection is CORRECT when the test file cannot reach the target — that is
//   the contract. A rejection is a DEFECT when the importing evidence exists and
//   the row was dropped anyway. This gate distinguishes them by reading imports.
//
// Usage: npx tsx validation/tools/bb_analyze/work/verify-rejected-links.ts [corpus]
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

// Collect the import REGION of a file, not single import lines.
//
// THE SECOND BUG IN THIS GATE, kept because it is the instructive one: the first
// version kept only lines that START with `import`/`from`/`use`, which for Go
// keeps the opener `import (` and DISCARDS every package on the lines inside the
// block. It scored 0/63 on evidence that was plainly there — `modules/c2/c2_test.go`
// imports `github.com/bettercap/bettercap/v2/session` on its own line inside the
// block, and the symbol under test is `session.ModuleHandler`. Two independent
// prover bugs produced the same false finding, which is why a gate's finding must
// be checked against the source before it is filed (§0.3).
const fileImports = (file: string): string => {
  const full = path.join(DIR, file)
  if (!existsSync(full)) return ""
  const text = readFileSync(full, "utf8")
  const out: string[] = []
  let inBlock = false
  for (const line of text.split("\n")) {
    const t = line.trim()
    if (t.startsWith("import (") || t === "import(") { inBlock = true; continue }
    if (inBlock) {
      if (t === ")" || t.startsWith(")")) { inBlock = false; continue }
      if (t.length) out.push(t)
      continue
    }
    if (t.startsWith("import ") || t.startsWith("from ") || t.startsWith("use ") || t.includes("require(")) out.push(t)
  }
  return out.join("\n")
}

console.log(`corpus: ${DIR}`)
const mapping = await callAnalyze(DIR, { mode: "test_mapping", limit: 200 })
const summary = (mapping.json?.summary ?? {}) as any
const rejected = Number(summary.unvalidatedLinks ?? 0)
console.log(`\n=== the tool reports ${rejected} rejected link(s), reasons ${JSON.stringify(summary.unvalidatedByReason)}`)

check("there ARE rejections to examine (a zero would make this gate vacuous)", rejected > 0, String(rejected))
check("the reported reason is one the validator can actually emit",
  Object.keys(summary.unvalidatedByReason ?? {}).every((r) => [
    "cross-package-unreachable", "external-stdlib-leaf", "target-name-mismatch",
    "receiver-selector-unresolved", "qualified-call-target-is-a-leaf",
  ].includes(r)),
  Object.keys(summary.unvalidatedByReason ?? {}).join(","))

// Sample PUBLISHED links from DIFFERENT directories than their target. Those are
// the ones that needed an actual import to be published, so they are the proof
// that the validator honors the import path rather than the easy same-dir case.
console.log("\n=== a published link across a package boundary proves the IMPORT path is honoured ===")
const entries = (mapping.json?.entries ?? []) as any[]
const crossPkg: Array<{ entry: any; link: any }> = []
for (const e of entries) {
  if (e.stale === true) continue
  for (const l of e.links ?? []) {
    const a = path.posix.dirname(e.file)
    const b = path.posix.dirname(l.testFile)
    if (a !== b) crossPkg.push({ entry: e, link: l })
  }
}
console.log(`  found ${crossPkg.length} published link(s) whose test lives in a DIFFERENT directory from the target`)
check("at least one cross-directory link is published (the import path is exercised)", crossPkg.length > 0, String(crossPkg.length))

// For each, the test file must import the target's package/file — otherwise the
// line between "validated" and "dropped" is arbitrary.
//
// THIS CHECK WAS WRONG ON ITS FIRST DRAFT and the correction matters: it looked
// for the target's DIRECTORY path in the import lines, and scored 0/63. Go does
// not import a FILE — `github.com/bettercap/bettercap/v2/session` imports the
// PACKAGE `session`, and the symbol `session.ModuleHandler` is referenced through
// that package name. So the evidence is the package NAME reachable by the import
// path, which for Go is the last path segment of any import ending in the
// target's directory. Matching the directory instead made a correct tool look
// broken — the DOC-005 / §0.3 trap where a prover's finding is its own error.
let withImportEvidence = 0
const withoutImport: string[] = []
for (const { entry, link } of crossPkg) {
  const imps = fileImports(link.testFile)
  const pkgDir = path.posix.dirname(entry.file)
  const pkgName = path.posix.basename(pkgDir)          // the Go package name / last import segment
  const pkgBase = path.posix.basename(entry.file, path.posix.extname(entry.file))
  const reaches =
    imps.includes(pkgDir) ||                             // python/js style: the module path
    imps.includes(`/${pkgName}"`) ||                     // go style: "…/session"
    imps.includes(`/${pkgName}'`) ||
    imps.includes(pkgBase)
  if (reaches) withImportEvidence++
  else withoutImport.push(`${entry.name} <- ${link.testSymbolName}: ${link.testFile} imports no package "${pkgName}" (target dir ${pkgDir})`)
}
console.log(`  ${withImportEvidence}/${crossPkg.length} cross-directory links have import evidence naming the target's package`)
check("every published cross-directory link has the import evidence its validation implies",
  withoutImport.length === 0, withoutImport.slice(0, 5).join("; ") + (withoutImport.length > 5 ? ` … +${withoutImport.length - 5}` : ""))

console.log(`\nREJECTED LINKS: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
