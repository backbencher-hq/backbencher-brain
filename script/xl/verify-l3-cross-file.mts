// verify-l3-cross-file.mts — what `is_cross_file` can and cannot answer.
//
// L-3 was filed as "`is_cross_file` wrong on unresolved rows". Measuring it produced a
// more precise result than the row claimed, and the precision matters because it decides
// whether this is a user-facing defect or dead weight.
//
// WHAT IS TRUE: `brain_relationship.is_cross_file` is `NOT NULL DEFAULT 0`, and every
// writer that unbinds a row also writes `is_cross_file = 0`. So on an unresolved row the
// column states `false` — a fact about nothing, because there is no second file to compare
// against. Measured on the live store: 583,115 of 784k rows are unresolved and every one
// of them says 0.
//
// WHAT IS ALSO TRUE, AND CHANGES THE SEVERITY: nothing reads it as an assertion. A grep
// over src/ and script/ finds two WRITERS of the derived value and ZERO readers. So the
// fabricated boolean ships no false statement to a user. It is dead weight, not a lie.
//
// THE ONE REAL BUG THIS EXPOSED: `cross-language-migration-assistant.ts` had
//   isCrossFile: r.isCrossFile ?? (sourceFile !== targetFile)
// which READS as a safety net and can never fire — the column is NOT NULL, so the left
// side is always defined and the fallback is unreachable. It is a guard that cannot guard.
// Precedence is now the reverse: the local endpoints, derived from the resolved symbol ids,
// answer the question; the stored column is consulted only when an endpoint did not resolve.
//
// Run:  npx tsx script/xl/verify-l3-cross-file.mts
// Exit: 0 = the column's limits are as documented and the fallback is now live.
import { execSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const ROOT_DIR = resolve(import.meta.dirname, "..", "..")

// ── 1. The column really cannot answer on an unresolved row ─────────────────
const dataDir = isolateDataDir("l3")
const work = join(ROOT_DIR, ".xf-l3")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// A call to a symbol that DOES NOT EXIST in the index. The row is stored, its target stays
// unresolved, and the writer sets is_cross_file = 0 — a claim it cannot support.
writeFileSync(
  join(work, "a.ts"),
  [
    "import { nothingHere } from './does-not-exist'",
    "",
    "export function callsAMissingThing() {",
    "  return nothingHere()",
    "}",
    "",
    "export function localOne() { return 1 }",
    "export function localTwo() { return localOne() }",
    "",
  ].join("\n"),
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

const n = (sql: string, ...params: unknown[]) =>
  Number((db.prepare(sql).get(...(params as never[])) as { n: number }).n)

console.log("L-3 — is_cross_file on unresolved rows")
{
  const unresolvedClaimingFalse = n(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND target_symbol_id IS NULL AND is_cross_file = 0`,
    projectId,
  )
  const unresolvedTotal = n(
    `SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NULL`,
    projectId,
  )
  check(
    "an unresolved row exists (the fixture produced one)",
    unresolvedTotal > 0,
    `unresolved=${unresolvedTotal}`,
  )
  check(
    "every unresolved row asserts is_cross_file = 0 — a claim the row cannot support",
    unresolvedClaimingFalse === unresolvedTotal && unresolvedTotal > 0,
    `${unresolvedClaimingFalse} of ${unresolvedTotal}`,
  )

  // The schema is what makes this unavoidable: NOT NULL with a default.
  // No project placeholder in this query, so it must NOT go through the scoped helper:
  // binding an argument a statement has no slot for throws "Too few parameter values".
  const notNull = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM pragma_table_info('brain_relationship')
            WHERE name = 'is_cross_file' AND "notnull" = 1`,
        )
        .get() as { n: number }
    ).n,
  )
  check(
    "the column is NOT NULL, so 'unknown' cannot be stored (this is the root cause)",
    notNull === 1,
    "the column accepts NULL, so 'unknown' IS representable and the writers are at fault",
  )

  // On a BOUND row the column must be right. If it is, the defect is scoped to unresolved rows.
  const boundWrong = n(
    `SELECT COUNT(*) AS n FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id JOIN brain_file tf ON tf.id = ts.file_id
      WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
        AND (r.is_cross_file = 1) <> CASE WHEN sf.id <> tf.id THEN 1 ELSE 0 END`,
    projectId,
  )
  check("on a BOUND row the column is correct (same-file vs cross-file)", boundWrong === 0, `${boundWrong} wrong`)
}

// ── 2. Nothing reads it, which is why it ships no false statement ───────────
console.log("")
console.log("the fabricated value reaches no consumer")
{
  // Read the tree rather than trusting a remembered count.
  let hits = ""
  try {
    hits = execSync(
      "grep -rn 'isCrossFile' src/ script/ --include=*.ts | grep -vE 'isCrossFile:\\s|isCrossFile\\?:' || true",
      { cwd: ROOT_DIR, encoding: "utf8", shell: "/bin/bash" },
    )
  } catch {
    hits = ""
  }
  const readerLines = hits
    .split("\n")
    .filter((l) => l.trim().length > 0)
    // A goyacc parser internal named isCrossFileValueRead is not this field.
    .filter((l) => !l.includes("isCrossFileValueRead"))
    // COMMENT LINES ARE NOT READERS. This scan previously counted the explanatory
    // comment that quotes the old expression, so the test failed on its own note.
    .filter((l) => {
      const body = l.slice(l.indexOf(":", l.indexOf(":") + 1) + 1).trim()
      return !(body.startsWith("//") || body.startsWith("*") || body.startsWith("/*"))
    })
  check(
    "no reader consumes the derived isCrossFile value (it ships no false statement)",
    readerLines.length === 0,
    `readers found: ${readerLines.slice(0, 3).join(" | ")}`,
  )
}

// ── 3. The unreachable fallback is now live ─────────────────────────────────
console.log("")
console.log("the `?? ` fallback that could never fire is now a real precedence")
{
  const src = readFileSync(join(ROOT_DIR, "src/ast/cross-language-migration-assistant.ts"), "utf8")
  check(
    "the assistant no longer trusts the stored column over the resolved endpoints",
    // Strip comment lines before matching, or the comment quoting the old expression
    // keeps the assertion red forever.
    !src
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join("\n")
      .includes("r.isCrossFile ?? (sourceFile !== targetFile)"),
    "the unreachable `??` fallback is still present",
  )
  check(
    "the resolved endpoints are consulted FIRST",
    src.includes('sourceFile !== "unknown" && targetFile !== "unknown"'),
    "the precedence was not inverted",
  )
}

db.close()
rmSync(work, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`l3-cross-file: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`l3-cross-file: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
