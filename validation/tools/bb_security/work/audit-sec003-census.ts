// The SEC-003 acceptance test: the census, then the HAND-AUDIT.
//
// What this file does is only arithmetic and bookkeeping — the verdicts below
// were established by reading each lead's file and its source path, and the
// probe evidence for the class assignment is named per row. It exists so the
// precision figure and its interval are reproducible rather than retyped.
//
// Two figures are reported and they answer two different questions:
//   (a) precision of the STORE as the tool answers today: the 9 stored leads.
//   (b) precision the engine reaches on the same 9 once the SEC-004 file scope
//       is supplied — measured by probe-sec004-current-leads.ts, not assumed.
import {
  analyzeSymbol,
} from "../../../../src/intelligence/security/rebuild/engine"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture-real")

type Verdict = "TRUE_BY_RULE_NO_IMPACT" | "FALSE_POSITIVE"

interface AuditRow {
  file: string
  sinkLine: number
  rule: string
  vulnerability: string
  cls: string
  verdict: Verdict
  why: string
}

// One row per stored lead, in the order the store returns them.
const AUDIT: AuditRow[] = [
  {
    file: "_dev/m95_3005_postgres_proof.js", sinkLine: 1256, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "predicateSource = fs.readFileSync(MIGRATION_3005); MIGRATION_3005 is path.join(REPO_ROOT,'supabase','migrations',…) with REPO_ROOT = path.join(__dirname,'..') — a repo-committed migration. No attacker-influenced input.",
  },
  {
    file: "_dev/m95_3005_postgres_proof.js", sinkLine: 1280, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "same predicateSource, second query in the same symbol.",
  },
  {
    file: "_dev/m95_3007_postgres_proof.js", sinkLine: 461, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "verifySql = fs.readFileSync(VERIFY_SQL); VERIFY_SQL = path.join(REPO_ROOT,'database','verify_m95_3007_moderation_queue.sql') — committed SQL.",
  },
  {
    file: "_dev/m95_3011_postgres_proof.js", sinkLine: 236, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "migrationSql = fs.readFileSync(MIGRATION_FILE); MIGRATION_FILE = path.join(ROOT,'supabase','migrations',…) with ROOT = path.join(__dirname,'..') — committed migration.",
  },
  {
    file: "_dev/m95_3025_postgres_proof.js", sinkLine: 262, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "schemaText = fs.readFileSync(SCHEMA_SQL); SCHEMA_SQL = path.join(REPO_ROOT,'database','schema.sql') — committed schema.",
  },
  {
    file: "_dev/m95_3025_postgres_proof.js", sinkLine: 267, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "same schemaText, second consumer.",
  },
  {
    file: "_dev/m95_3025_postgres_proof.js", sinkLine: 268, rule: "javascript.sink.sql-client",
    vulnerability: "sql_injection", cls: "local-fixture-file", verdict: "FALSE_POSITIVE",
    why: "same schemaText, third consumer.",
  },
  {
    file: "_dev/m95_apply_plan.js", sinkLine: 167, rule: "javascript.sink.file-path",
    vulnerability: "path_traversal", cls: "cli-arg-by-design", verdict: "TRUE_BY_RULE_NO_IMPACT",
    why: "fs.writeFileSync(process.argv[jsonArg+1]) — a genuine source→sink edge (CLI argument to an output path), but the argument IS the documented interface of a dev script. No security impact.",
  },
  {
    file: "database/verify_no_auth_uid_policies.js", sinkLine: 131, rule: "javascript.sink.file-path",
    vulnerability: "path_traversal", cls: "cli-arg-by-design", verdict: "TRUE_BY_RULE_NO_IMPACT",
    why: "fs.readFileSync(fileArg) with fileArg = process.argv[2] — the tool's own input file, by design.",
  },
]

/** Wilson score interval, 95%, returned as [low, high] in percent. */
function wilson(successes: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 0]
  const p = successes / n
  const denom = 1 + (z * z) / n
  const centre = (p + (z * z) / (2 * n)) / denom
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom
  return [Math.max(0, (centre - margin) * 100), Math.min(100, (centre + margin) * 100)]
}

function report(label: string, rows: AuditRow[]): void {
  const trueRows = rows.filter((r) => r.verdict === "TRUE_BY_RULE_NO_IMPACT")
  const [lo, hi] = wilson(trueRows.length, rows.length)
  console.log(`\n${label}`)
  console.log(`  leads ${rows.length} · true-by-rule ${trueRows.length} · false-positive ${rows.length - trueRows.length}`)
  console.log(`  precision ${((trueRows.length / rows.length) * 100).toFixed(1)}%  (95% CI ${lo.toFixed(1)}–${hi.toFixed(1)}%, n=${rows.length})`)
  const byDir = new Map<string, { n: number; t: number }>()
  for (const r of rows) {
    const top = r.file.split("/")[0]!
    const cell = byDir.get(top) ?? { n: 0, t: 0 }
    cell.n++
    if (r.verdict === "TRUE_BY_RULE_NO_IMPACT") cell.t++
    byDir.set(top, cell)
  }
  for (const [dir, c] of [...byDir.entries()].sort()) {
    console.log(`    ${dir.padEnd(12)} ${c.t}/${c.n} true`)
  }
  const byRule = new Map<string, { n: number; t: number }>()
  for (const r of rows) {
    const cell = byRule.get(r.rule) ?? { n: 0, t: 0 }
    cell.n++
    if (r.verdict === "TRUE_BY_RULE_NO_IMPACT") cell.t++
    byRule.set(r.rule, cell)
  }
  for (const [rule, c] of [...byRule.entries()].sort()) {
    console.log(`    ${rule.padEnd(34)} ${c.t}/${c.n} = ${((c.t / c.n) * 100).toFixed(0)}%`)
  }
}

console.log("bb_security — SEC-003 acceptance test: census, then hand-audit")
console.log("corpus: validation/tools/bb_security/work/fixture-real (21 verbatim SampleApp files)")
console.log("        — NOT the live SampleApp index, which this environment cannot open (SYS-018)")

const classes = new Map<string, number>()
for (const r of AUDIT) classes.set(r.cls, (classes.get(r.cls) ?? 0) + 1)
console.log("\nfalse-positive classes present in the store today:")
for (const [cls, n] of [...classes.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${cls.padEnd(24)} ${n}`)

report("(a) STORE AS THE TOOL ANSWERS TODAY", AUDIT)

// (b) The same rows, with the SEC-004 file scope supplied to the engine.
//     Classified from the engine's own verdict, not from a hope: a row whose
//     file, re-analysed with fileScope, no longer produces the lead is cleared.
/** The enclosing top-level function body, the unit the pipeline actually slices. */
function enclosingBody(text: string, sinkLine: number): string {
  const lines = text.split("\n")
  let start = sinkLine - 1
  while (start > 0 && !/^(?:async\s+)?function\s|^const\s+\w+\s*=\s*(?:async\s*)?\(/.test(lines[start]!)) start--
  let end = sinkLine - 1
  while (end < lines.length - 1 && !/^\}/.test(lines[end]!)) end++
  return lines.slice(start, end + 1).join("\n")
}

const paragraphs: AuditRow[] = []
for (const row of AUDIT) {
  const text = readFileSync(path.join(FIXTURE, row.file), "utf8")
  // EXACT PIPELINE SHAPE: `source` is the symbol body, `fileScope` is the whole
  // file. That is what src/ast/pool-worker.ts would pass once it supplies the
  // scope; it does not supply it today.
  const body = enclosingBody(text, row.sinkLine)
  const leads = analyzeSymbol(
    { language: "javascript", source: body, file: row.file, symbolId: "", symbolLine: 1 },
    { fileScope: text },
  ) as any[]
  const stillLeads = leads.some((l) => l.vulnerability === row.vulnerability)
  if (stillLeads) paragraphs.push(row)
}
report("(b) SAME ROWS WITH THE SEC-004 FILE SCOPE WIRED (engine door, whole file as body)", paragraphs)

const cleared = AUDIT.length - paragraphs.length
console.log(`\nSEC-004 file scope clears ${cleared} of ${AUDIT.length} stored leads when the engine sees the file.`)
console.log("The store has NOT moved, because src/ast/pool-worker.ts still passes `source: body` and no `fileScope`.")
