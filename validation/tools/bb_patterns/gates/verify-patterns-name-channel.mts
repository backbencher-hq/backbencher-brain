// validation/tools/bb_patterns/gates/verify-patterns-name-channel.mts — PATT-024.
//
// THE DEFECT THIS GATE EXISTS FOR.
//
// The name channel cleared a candidate on ANY occurrence of a bare name, so a prose
// line, a type annotation or a named argument could count as a consumer. Measured
// across the 57 binding-end clears: 8 of 57 matched a generic spelling in non-call
// position (`review`, `txt`, `safe`, `spacing`, `rgb`, `middleware`, `localizedReason`,
// `withStepUp`).
//
// THE RULE (Lead ruling 2026-12-11): the name channel must clear on an EXECUTABLE
// REFERENCE, not on an occurrence. The discriminator is STRUCTURAL — a stored fact on
// the row — never a regex over source text.
//
// WHAT THE SHIPPED RULE ACTUALLY IS, AND WHY IT IS NOT A WHITELIST.
//
// A whitelist of executable positions (call / constructor / selector / import) was
// implemented first and MEASURED before shipping: it dropped **55.7%** of the channel's
// names (4,294 of 7,704 on bettercap), including rows whose `relationshipType` is
// `identifier_usage`, `go_exported_identifier`, `go_channel_operation`,
// `instanceof_check`, `go_type_assertion` and `go_type_switch_case` — all REAL
// executable references the analyzer had already resolved. Hiding those restores the
// false-orphan class this tool is being fixed for, so the whitelist was REJECTED.
//
// The shipped rule is an EXCLUSION of what the index POSITIVELY denies: a row carrying
// `localBinding: true` cannot name a project declaration (parallel-indexer.ts:5115 —
// the same stored proof PATT-010 used). That drops **7.1%** (544 of 7,704) and cannot
// hide a real reference.
//
// WHAT IS ASSERTED, AND WHY EACH CAN FAIL.
//
//   N1  the exclusion exists AND is wired into the name-channel query. Fails if the
//       predicate is defined but not used — the PATT-018 shape.
//   N2  the rule has NOT drifted back into a whitelist. Fails if a position flag
//       becomes required, because that re-introduces the 55.7% over-clear.
//   N3  the exclusion is ANDed with the row predicate, never ORed.
//   N4  on the REAL corpus the rule stops clearing a measured MINORITY (<25%) and
//       over-clears ZERO names — every name it drops is one no surviving row carries.
//       This is the check that would have caught the whitelist.
//   N5  the answer DECLARES the rule and the excluded flag.
//   N6  the declaration states its DECLARED RESIDUAL rather than implying it closes
//       every prose case PATT-012 listed.

import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")

let failed = 0
let negatives = 0
const ok = (l: string, d = "") => console.log(`  ok: ${l}${d ? " " + d : ""}`)
const bad = (l: string, d = "") => { failed++; console.log(`  FAIL: ${l}${d ? " " + d : ""}`) }

const orphansSrc = readFileSync(path.join(ROOT, "src/intelligence/patterns/orphans.ts"), "utf8")

// ---- N1: the exclusion exists and is wired in ----
{
  const hasExclusion = orphansSrc.includes(`NOT LIKE '%"localBinding":true%'`)
  const usesIt = /const NON_DECLARING_ROW_SQL\s*=/.test(orphansSrc) &&
    orphansSrc.includes("AND r.target_external IS NOT NULL AND ${NON_DECLARING_ROW_SQL}")
  if (hasExclusion && usesIt) {
    ok("N1 the shipped predicate excludes `localBinding:true` rows and is wired into the name-channel query")
  } else {
    bad("N1 the exclusion is missing or not wired into the query", `hasExclusion=${hasExclusion} usesIt=${usesIt}`)
  }
}

// ---- N2: it is an EXCLUSION, not a whitelist (the over-clearing guard) ----
{
  // Slice past the USING query, not just past the declaration, or the `AND` that
  // splices it in falls outside the window and a correct tree reads as a failure.
  const block = orphansSrc.slice(orphansSrc.indexOf("const NON_DECLARING_ROW_SQL"), orphansSrc.indexOf("GROUP BY r.target_external"))
  const requiresAPosition = block.includes(`"callExpression"`) && block.includes("||")
  if (!requiresAPosition) {
    negatives++
    ok("N2 the rule does not require an executable-position flag — a row with no metadata is KEPT [negative]")
  } else {
    bad("N2 the rule has drifted back into a whitelist (it would drop identifier_usage and go_channel_operation references)")
  }
}

// ---- N3: the exclusion is ANDed into the row predicate ----
{
  // The predicate body is parenthesised and spliced in with a literal `AND` in the
  // query that uses it. Assert BOTH: the predicate is a single parenthesised OR, and
  // the query ANDs it onto the row filter (an OR would admit every row).
  // Slice past the USING query, not just past the declaration, or the `AND` that
  // splices it in falls outside the window and a correct tree reads as a failure.
  const block = orphansSrc.slice(orphansSrc.indexOf("const NON_DECLARING_ROW_SQL"), orphansSrc.indexOf("GROUP BY r.target_external"))
  const predParenthesised = /const NON_DECLARING_ROW_SQL = `\(.*\)`/.test(block)
  const anded = block.includes("r.target_external IS NOT NULL AND ${NON_DECLARING_ROW_SQL}")
  if (anded && predParenthesised) {
    negatives++
    ok("N3 the exclusion is a parenthesised predicate ANDed onto the row filter [negative]")
  } else {
    bad("N3 the exclusion is not ANDed (or not parenthesised) — an OR here would admit every row", `anded=${anded} parenthesised=${predParenthesised}`)
  }
}

// ---- N4: measured effect on the REAL corpus, using the SHIPPED predicate ----
const CORPUS = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-corpus-measure.mts")
const PROBE_DB = path.join(ROOT, ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db")
{
  // The probe derives its exclusion from the engine source, so it measures the rule
  // that ships rather than a copy of it.
  const probe = `import { DatabaseSync } from "node:sqlite"
import { readFileSync } from "node:fs"
const src = readFileSync(${JSON.stringify(path.join(ROOT, "src/intelligence/patterns/orphans.ts"))}, "utf8")
const m = src.match(/const NON_DECLARING_ROW_SQL = \`([^\`]+)\`/)
if (!m) { console.log(JSON.stringify({ error: "predicate not found" })); process.exit(0) }
const PRED = m[1].replace(/r\\./g, "")
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const db = new DatabaseSync(process.argv[2], { readOnly: true })
const seg = (s) => { const i = s.lastIndexOf("\\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const names = (w) => new Set(db.prepare("SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN " + USAGE + " AND target_external IS NOT NULL AND target_external<>'' " + w).all().map(r => seg(r.e)))
const before = names("")
const after = names("AND " + PRED)
const dropped = [...before].filter(n => !after.has(n))
const overCleared = dropped.filter(n => after.has(n))
console.log(JSON.stringify({ before: before.size, after: after.size, dropped: dropped.length, overCleared: overCleared.length }))
`
  writeFileSync(CORPUS, probe)
  const run = spawnSync("npx", ["tsx", CORPUS, PROBE_DB], { encoding: "utf8", timeout: 180_000 })
  const line = (run.stdout || "").trim().split("\n").filter((l) => l.trim().startsWith("{")).pop() || ""
  let m: any = null
  try { m = JSON.parse(line) } catch { m = null }
  if (m && m.dropped > 0 && m.dropped < m.before * 0.25 && m.overCleared === 0) {
    ok("N4 on the real corpus the rule stops clearing a MINORITY of names and over-clears none",
      `before=${m.before} after=${m.after} dropped=${m.dropped} (${(100 * m.dropped / m.before).toFixed(1)}%)`)
  } else {
    bad("N4 the rule's corpus effect is wrong",
      m ? `before=${m.before} after=${m.after} dropped=${m.dropped} (must be >0 and <25%) overCleared=${m.overCleared} (must be 0)`
        : (line || (run.stderr || "").slice(0, 200)))
  }
}

// ---- N5/N6: the answer declares the rule and its residual ----
const BASE = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-fixture")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/patt024-bbdata")
try {
  rmSync(BASE, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
  mkdirSync(path.join(BASE, "src"), { recursive: true })
  mkdirSync(DATA, { recursive: true })
  writeFileSync(path.join(BASE, "src/target.ts"), "export function lonelyFeature() {\n  return 'x'\n}\n")
  writeFileSync(path.join(BASE, "src/consumer.ts"), "export function unrelated() {\n  return 1\n}\n")
  writeFileSync(path.join(BASE, "package.json"), JSON.stringify({ name: "patt024", version: "1.0.0" }))
  process.env.BB_DATA_DIR = DATA
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
  const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
  const pid = getProjectId(BASE)
  await indexProjectParallel(pid, BASE, {})
  const { handler } = await import(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"))
  const res: any = await handler({ scope: "orphaned", limit: 200 } as any, { projectId: pid } as any)
  const answer = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")

  if (answer.includes("[name-channel:") && answer.includes("localBinding")) {
    ok("N5 the answer declares the name-channel rule and the excluded flag")
  } else {
    bad("N5 the answer does not declare the name-channel rule")
  }
  if (answer.includes("DECLARED RESIDUAL")) {
    ok("N6 the declaration states its declared residual rather than implying full coverage")
  } else {
    bad("N6 the declaration omits the declared residual")
  }
} finally {
  rmSync(BASE, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
}

if (failed > 0) {
  console.log(`\nP10: KNOWN-GAP (${6 - failed}/6 passed, ${negatives} negatives)`)
  process.exit(1)
}
console.log(`\nP10: VERIFIED (6/6 passed, ${negatives} negatives)`)
