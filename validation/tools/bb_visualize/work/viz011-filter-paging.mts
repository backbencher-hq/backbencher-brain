// VIZ-011 GATE — paging stays prefix-stable when a filter REMOVES rows from the ordered set.
//
// WHY THE EXISTING PROVER MISSED THIS. `paging-integrity.mts` walks offsets on corpora where the
// noise filter removes NOTHING (`scopeMatches === totalNodesAvailable`, measured on bettercap:
// modules 49,217/49,217, packets 451/451, js 80/80). Every page then tiles and the property holds
// *by construction* — the SQL window and the declared total count the same population. The defect
// needs a filter whose removals fall INSIDE the order, i.e. `noiseRemoved > 0`. Neither existing
// prover ever asks for one, so a green walk proves paging over an UNFILTERED set only.
//
// WHAT IS ASSERTED (the property, not an example):
//   For a fixed scope+filter, a page read as pages of m EQUALS the slice [offset, offset+m) of the
//   SAME query read as one wide page. This is prefix stability, and it is what makes `nextOffset`
//   a cursor rather than a guess.
//
// The walk must also REACH the declared total: if it stops early, rows were lost silently — the
// failure VIZ-008 named for the no-filter case, here with a filter applied.
//
// Run:
//   export BB_DATA_DIR=<repo>/.bbdata-readonly BB_NO_AUTO_REFRESH=1
//   bun run validation/tools/bb_visualize/work/viz011-filter-paging.mts
// Exits 1 when the property is violated (RED), 0 when it holds (GREEN), 2 when the corpus makes
// the measurement vacuous (no filter removes anything — the state that hid the defect).
import { spawnSync } from "node:child_process"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const TARGET = process.env.VIZ011_TARGET ?? "<corpus-root>/bettercap"

const ask = (args: Record<string, unknown>): any => {
  const r = spawnSync(
    "node",
    ["bin/bb", "tool", "bb_visualize", "--dir", TARGET, "--args", JSON.stringify({ format: "json", ...args })],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1" }, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 },
  )
  const text = `${r.stdout ?? ""}`
  const start = text.indexOf("{")
  // A missing answer is a RESULT, not a crash: under load a call can exit non-zero with no
  // payload, and a stack trace would hide which case and which offset produced it. The
  // failure is thrown with that context so the caller records it as a named failure.
  if (start < 0) throw new Error(`no JSON from bb_visualize (exit ${r.status}) for ${JSON.stringify(args)}: ${(r.stderr ?? "").slice(0, 200)}`)
  const parsed = JSON.parse(text.slice(start))
  // The tool answers with ONE bounded envelope ({ summary, data }); flatten for assertion,
  // exactly as the owner-fold gate does, so no predicate here is written against the shape.
  return parsed && "summary" in parsed && "data" in parsed
    ? { ...parsed.data, ...parsed.summary }
    : parsed
}
const idOf = (n: any): string => `${n.name}@${String(n.filePath ?? "").split("/").pop()}:${n.line}`

const failures: string[] = []
let checkedAny = false

// CASE A — `includeTests:false` on a module whose test files sit INSIDE the order.
// CASE B — `excludePatterns` removing a real subtree. Both are supported filters, not fixtures.
const CASES: Array<{ name: string; args: Record<string, unknown>; fullWalk: boolean }> = [
  // The TILING case: large enough that a 400-node wide read is a real prefix, so the
  // page-vs-wide comparison is a strict prefix test rather than the whole set.
  // TILING ONLY on the large scope: a complete walk here at 2 nodes/page would need
  // ~24,000 calls, which is a cost the property does not require — tiling against a wide
  // read already proves prefix stability at every sampled offset.
  { name: "includeTests=false (module/modules)", args: { scope: "module", target: "modules", includeTests: false }, fullWalk: false },
  // The FULL-WALK case: small enough (35 drawable, 16 removed) that a complete walk can
  // actually be followed to the end, which is the stronger assertion condition 3 asks for —
  // the walk must REACH totalNodesAvailable, not merely not-overlap.
  { name: "includeTests=false (module/modules/c2) FULL WALK", args: { scope: "module", target: "modules/c2", includeTests: false }, fullWalk: true },
  // The negative control: a filter that removes nothing must be reported VACUOUS, never GREEN.
  { name: "excludePatterns=[_dev] (module/modules)", args: { scope: "module", target: "modules", excludePatterns: ["_dev"] }, fullWalk: false },
]

for (const c of CASES) {
  let wide: any
  try {
    wide = ask({ ...c.args, maxNodes: 400 })
  } catch (error) {
    failures.push(`${c.name}: the wide reference read failed — ${String((error as Error).message).slice(0, 160)}`)
    console.log(`    SKIPPED: wide read failed (${String((error as Error).message).slice(0, 90)})`)
    continue
  }
  const recon = wide.considered?.page?.totalReconciliation ?? {}
  const removed = Number(recon.noiseRemoved ?? 0)
  const total = Number(wide.totalNodesAvailable ?? 0)
  console.log(`\n=== ${c.name}`)
  console.log(`    totalNodesAvailable=${total}  scopeMatches=${recon.scopeMatches}  noiseRemoved=${removed}`)

  if (removed <= 0) {
    console.log("    VACUOUS: this filter removed nothing, so it cannot expose an order/count mismatch")
    continue
  }
  checkedAny = true
  const wideIds = (wide.nodes ?? []).map(idOf)
  console.log(`    wide page returned ${wideIds.length} of ${total}`)

  let mismatches = 0
  const shown: string[] = []
  for (let off = 0; off < 30; off += 2) {
    const page = ask({ ...c.args, maxNodes: 2, offset: off })
    const got = (page.nodes ?? []).map(idOf)
    const want = wideIds.slice(off, off + 2)
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      mismatches++
      if (shown.length < 3) shown.push(`      off=${off}: got=[${got.join(",")}] want=[${want.join(",")}]`)
    }
  }
  console.log(`    tiling mismatches: ${mismatches}/15`)
  for (const s of shown) console.log(s)
  if (mismatches > 0) failures.push(`${c.name}: ${mismatches}/15 pages do not tile with the wide read`)

  // The walk must also not terminate early: follow nextOffset until null and count what it saw.
  // THE FULL WALK, to the end — only where the scope is small enough to finish. The
  // assertion is that the walk REACHES `totalNodesAvailable` (condition 3), which is
  // stronger than "pages do not overlap".
  if (!c.fullWalk) {
    console.log(`    (full walk skipped: this scope would need ~${Math.ceil(total / 2)} pages; tiling already proves prefix stability)`)
    continue
  }
  let cursor: number | null = 0
  let seen = 0
  const walked: string[] = []
  const guardMax = Math.max(20, Math.ceil(total / 2) + 10)
  for (let guard = 0; guard < guardMax && cursor !== null; guard++) {
    const page = ask({ ...c.args, maxNodes: 2, offset: cursor })
    const got = (page.nodes ?? []).map(idOf)
    if (got.length === 0) {
      failures.push(`${c.name}: walk stopped at offset ${cursor} with 0 rows while ${total - seen} of ${total} were unseen`)
      break
    }
    walked.push(...got)
    seen += got.length
    cursor = page.considered?.page?.nextOffset ?? null
  }
  const unique = new Set(walked).size
  console.log(`    walk followed nextOffset: ${seen} rows reached (${unique} unique), ${total} declared`)
  if (seen < total) {
    failures.push(`${c.name}: walk reached only ${seen} of ${total} declared symbols`)
  }
  if (unique !== seen) {
    failures.push(`${c.name}: walk repeated ${seen - unique} row(s) — a page drew a symbol an earlier page already drew`)
  }
}

if (!checkedAny) {
  console.error("VIZ-011: VACUOUS — no case removed a row, so nothing was measured")
  process.exit(2)
}

console.log("")
if (failures.length) {
  console.error(`VIZ-011 FILTER PAGING: FAIL (${failures.length})`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log("VIZ-011 FILTER PAGING: PASS")
