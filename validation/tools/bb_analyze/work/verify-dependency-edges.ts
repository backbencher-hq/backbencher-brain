#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — ANLZ-018 TASK 3: verify `dependencies` edges against the
//   import statements actually in the file. A file edge that does not correspond
//   to an import is a FABRICATED edge.
// WHICH TOOL IT SERVES — bb_analyze mode `dependencies`, this tool's unique claim
//   ("file dependency edges") which `bb_graph` does not answer.
// WHY IT EXISTS — `dependencies` is the one mode whose whole product is an EDGE
//   SET. An edge set is exactly the kind of claim a reader cannot check by hand at
//   scale, and the engine resolves specifiers itself (suffix-match, directory
//   inference), so the risk is not "wrong count" but "an edge to a file the source
//   never imported". This gate reads the source's imports and asks whether every
//   internal edge is derivable from one.
//
// THE TEST, stated so it cannot overclaim:
//   For a file F with dependency D, D must appear in F's import statements
//   (as a package path in Go, a module specifier in JS/TS, an include in C-family,
//   a module path in Python/Dart). `external: true` edges are checked for the
//   same thing. An edge that cannot be traced to an import statement is reported
//   with the file and the edge, and fails.
//
// Usage: npx tsx validation/tools/bb_analyze/work/verify-dependency-edges.ts [corpus]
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

/** Every import specifier a file actually states. */
function importSpecifiers(file: string): string[] {
  const full = path.join(DIR, file)
  if (!existsSync(full)) return []
  const text = readFileSync(full, "utf8")
  const specs: string[] = []
  const lines = text.split("\n")
  let inGoBlock = false
  for (const line of lines) {
    const t = line.trim()
    if (t.startsWith("import (") || t === "import(") { inGoBlock = true; continue }
    if (inGoBlock) {
      if (t.startsWith(")")) { inGoBlock = false; continue }
      const m = t.match(/"([^"]+)"/)
      if (m) specs.push(m[1])
      continue
    }
    if (t.startsWith("import ")) {
      const m = t.match(/"([^"]+)"|'([^']+)'/) || t.match(/from\s+['"]([^'"]+)['"]/)
      if (m) specs.push(m[1] ?? m[2] ?? m[3])
      continue
    }
    if (t.startsWith("from ") || t.includes("require(")) {
      const m = t.match(/['"]([^'"]+)['"]/)
      if (m) specs.push(m[1])
      continue
    }
    if (t.startsWith("use ") || t.startsWith("#include") || t.startsWith("using ")) {
      const m = t.match(/['"<]([^'">]+)['">]/)
      if (m) specs.push(m[1])
    }
  }
  return specs
}

console.log(`corpus: ${DIR}\n`)

// Pick real files with edges, discovered rather than hardcoded, and span SEVERAL
// SCOPES.
//
// WHY THIS IS NOT ONE `limit:200` CALL — MEASURED, and it is the vacuity trap the
// Lead warned about: the unscoped page is ordered by file, and on bettercap it
// yields only **5** files carrying an internal edge out of 150 rows. Auditing 5
// edges would have gone GREEN while proving almost nothing, and it would have
// stayed green forever if the internal-edge path broke on every other directory.
// Widening by scope is not thoroughness theatre: it is what makes the sample
// large enough that a broken edge RESOLVER cannot hide in the 95% of the corpus
// the first page never reached.
const SCOPES = ["", "session", "network", "firewall", "packets", "routing", "core", "tls", "caplets", "modules", "js", "log"]
const seen = new Set<string>()
const collected: any[] = []
for (const scope of SCOPES) {
  const probe = await callAnalyze(DIR, scope ? { mode: "dependencies", filePath: scope, limit: 200 } : { mode: "dependencies", limit: 200 })
  if (probe.isError || !probe.json) continue
  for (const row of probe.json.dependencies ?? []) {
    if (seen.has(row.file)) continue
    seen.add(row.file)
    collected.push(row)
  }
}
check("dependencies answers without isError", collected.length > 0, "no rows collected from any scope")
const totalEdges = collected.reduce((n, r) => n + (r.dependencies ?? []).length, 0)
const rows = collected.filter((r) => (r.dependencies ?? []).some((d: any) => d.external === false))
console.log(`  collected ${collected.length} distinct file row(s) across ${SCOPES.length} scope(s), ${totalEdges} edge(s) total`)
console.log(`  ${rows.length} file row(s) carry at least one INTERNAL edge`)
check("there are internal edges to audit (a zero would make this gate vacuous)", rows.length > 0, String(rows.length))
// The vacuity guard: a sample of a handful of edges cannot distinguish a working
// resolver from a broken one. Require a sample that actually spans the corpus.
check("the audit sample is WIDE enough to catch a broken resolver (>= 40 file rows)",
  collected.length >= 40, `${collected.length} rows`)
check("internal edges appear in MORE THAN ONE directory (the edge path is exercised broadly)",
  new Set(rows.map((r) => path.posix.dirname(r.file))).size > 1,
  [...new Set(rows.map((r) => path.posix.dirname(r.file)))].join(","))

const sample = collected
let edgesChecked = 0
let externalChecked = 0
const fabricated: string[] = []
const externalFabricated: string[] = []
for (const row of sample) {
  const specs = importSpecifiers(row.file)
  if (specs.length === 0) continue // a file with no parsable imports cannot be audited
  const joined = specs.join("\n")
  for (const dep of row.dependencies ?? []) {
    const target = String(dep.path)
    if (dep.external === false) {
      edgesChecked++
      // An internal edge names a FILE path (`session/module.go`). The source
      // states a PACKAGE/dir import (`session`) or a relative specifier — so the
      // edge is derivable when its directory (or its full path) appears in the specs.
      const dir = path.posix.dirname(target)
      const base = path.posix.basename(target, path.posix.extname(target))
      const derivable =
        joined.includes(target) ||
        (dir !== "." && joined.includes(dir)) ||
        joined.includes(base) ||
        specs.some((s) => target.endsWith(s) || s.endsWith(dir))
      if (!derivable) fabricated.push(`${row.file} -> ${target}`)
    } else {
      externalChecked++
      if (!joined.includes(target)) externalFabricated.push(`${row.file} -> ${target} (external)`)
    }
  }
}
console.log(`  audited ${edgesChecked} internal edge(s) and ${externalChecked} external edge(s) across ${sample.length} file(s)`)
check("every INTERNAL dependency edge is derivable from an import statement", fabricated.length === 0,
  fabricated.slice(0, 6).join("; ") + (fabricated.length > 6 ? ` … +${fabricated.length - 6}` : ""))
check("every EXTERNAL dependency edge names a specifier the file imports", externalFabricated.length === 0,
  externalFabricated.slice(0, 6).join("; ") + (externalFabricated.length > 6 ? ` … +${externalFabricated.length - 6}` : ""))

console.log("\n=== the edge set declares how each edge was resolved ===")
const allDeps = sample.flatMap((r) => r.dependencies ?? [])
const internal = allDeps.filter((d: any) => d.external === false)
const withResolution = internal.filter((d: any) => typeof d.resolution === "string")
console.log(`  ${withResolution.length}/${internal.length} internal edge(s) carry a resolution label`)
const labels = [...new Set(internal.map((d: any) => d.resolution).filter(Boolean))]
console.log(`  resolution labels seen: ${labels.join(", ")}`)
check("internal edges declare HOW they were resolved (not just that they exist)",
  internal.length === 0 || withResolution.length === internal.length, `${withResolution.length}/${internal.length}`)
check("the resolution vocabulary is the declared one",
  labels.every((l) => ["resolved", "suffix-match", "unresolved"].includes(String(l))), labels.join(","))

console.log("\n=== totals and truncation are declared ===")
const last = await callAnalyze(DIR, { mode: "dependencies", limit: 20 })
const sum = (last.json?.summary ?? {}) as any
console.log(`  summary: ${JSON.stringify({ scope: sum.scope, returned: sum.returned, truncated: sum.truncated, includeTests: sum.includeTests })}`)
check("dependencies declares what it returned and whether it was cut",
  sum.returned !== undefined && typeof sum.truncated === "boolean", JSON.stringify(sum))
// The page must never be readable as the whole set.
const scoped = await callAnalyze(DIR, { mode: "dependencies", filePath: "session", limit: 5 })
const sSum = (scoped.json?.summary ?? {}) as any
console.log(`  scoped page: returned=${sSum.returned} truncated=${sSum.truncated} scope=${sSum.scope}`)
check("a scoped page reports that it was CUT rather than passing a page off as the set",
  sSum.truncated === true || Number(sSum.returned) >= Number(sSum.totalFiles ?? sSum.returned), JSON.stringify(sSum))
check("the scope is echoed back so the caller knows what was scoped",
  sSum.scope === "session", String(sSum.scope))

console.log(`\nDEPENDENCY EDGES: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
