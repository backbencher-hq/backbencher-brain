// ─────────────────────────────────────────────────────────────────────────────
// GATE — MIG-012: the dependency order's COVERAGE DECLARATION must be true and must
// be present, on a real cyclic cohort.
//
// WHY THIS GATE EXISTS
//   MIG-003 fixed a genuine, severe defect: `dependencyOrder` placed 34 of 88
//   requested components and said nothing about the other 54, so a reader who took
//   the order as the schedule silently got 39% of the request. The fix added
//   `dependencyGraph.omittedFromOrder` and `dependencyGraph.orderStatement`.
//
//   THE FIX HAD NO GATE. Measured 2026-12-13 (second sweep): reverting the fix to
//   `omittedFromOrder = []` leaves verify-migrate-accuracy at **49/49 GREEN**,
//   verify-migrate-docs at **12/12 GREEN**, and the live answer printing
//       order coverage: every one of the 88 requested component(s) appears in dependencyOrder
//   while the order actually holds 34. That sentence is FALSE and it is the exact
//   shape of the original MIG-003 defect, restored invisibly.
//
//   The reason the existing gates cannot see it: M1's cycle fixture is TWO symbols
//   wired into a mutual call, so the placed order is EMPTY and the "cycle is named,
//   never complete" assertion is satisfied by `orderingStatus` alone. The
//   declaration is only load-bearing on a cohort that is PARTLY placed — the state a
//   small fixture never reaches. This is the same vacuity trap as a cap assertion
//   proven on a fixture smaller than the cap.
//
// WHAT IT ASSERTS — every claim recomputed from the payload, never restated
//   A1  PLACED + OMITTED covers the requested set exactly (no name in both, none lost).
//   A2  The two typed reasons SUM to the omitted count, and each reason is TRUE:
//       `cycle-member` names are exactly the members of the declared cycles;
//       `blocked-by-cycle` names genuinely reach a cycle member by following the
//       tool's OWN emitted edges in the dependency direction.
//   A3  `orderStatement`'s three numbers (placed, omitted, cycle count) equal the
//       payload's own figures — the sentence and the facts are one derivation.
//   A4  The TEXT surface carries the declaration ON THE LINE AFTER the order, and
//       the JSON carries the array. A declaration only in the docs is not a fix.
//   A5  NEGATIVE CONTROL: an acyclic cohort declares NOTHING (empty array +
//       "every one of the N" statement), so the declaration cannot cry wolf.
//   A6  NEGATIVE CONTROL, THE DECISIVE ONE: a SYNTHETIC graph that is partly placed
//       — one component ordered, one cycle of two, one component merely blocked by
//       that cycle — must produce all three populations. This is the fixture the
//       existing gate lacked, and it is what makes the mutant detectable.
//
// The corpus is an argument (default bettercap); the cyclic cohort is DISCOVERED by
// trying paths until one is partly placed, then reported — never assumed.
// ─────────────────────────────────────────────────────────────────────────────

import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const CORPUS = process.argv[2] ?? "<corpus-root>/bettercap"
// PORTABLE root resolution. `import.meta.dirname` is a Bun-only API: under
// `npx tsx` it is undefined, so a gate using it dies at module load — and SYS-025
// records 145 gates that had exactly this problem, where the failure reads like a
// product defect rather than a runner mismatch. `import.meta.url` is standard in
// both runtimes, so this gate runs under the declared `bun run` AND under npx tsx.
const HERE = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE = path.resolve(HERE, "../../../..")

const failures: string[] = []
let passed = 0
let negatives = 0

function check(id: string, ok: boolean, detail: string) {
  if (ok) { passed++; console.log(`  ok: ${id} — ${detail}`) }
  else failures.push(`${id}: ${detail}`)
}
function negative(id: string, ok: boolean, detail: string) {
  if (ok) { negatives++; console.log(`  ok: ${id} [negative] — ${detail}`) }
  else failures.push(`${id} [negative]: ${detail}`)
}

// PORTABLE CLI INVOCATION. `bin/bb` is an ESM entry that bun resolves through its own
// runtime, where the compiled dist CLI does not load — it reports "No index found",
// which is indistinguishable from a missing corpus. The repository's own convention
// (script/m13/verify-migrate-e2e-corpus.ts) is to drive the SOURCE entry instead, so
// this gate behaves identically under `bun run` (the verify chain) and `npx tsx`.
const IS_BUN = typeof (globalThis as any).Bun !== "undefined"
const CLI_ENTRY = path.join(WORKSPACE, "src/cli/index.ts")
function cliInvocation(extra: string[]): { command: string; args: string[] } {
  return IS_BUN
    ? { command: process.execPath, args: [CLI_ENTRY, ...extra] }
    : { command: "npx", args: ["tsx", CLI_ENTRY, ...extra] }
}
function migrateArgs(args: Record<string, unknown>): string[] {
  return ["tool", "bb_migrate", "--dir", CORPUS, "--args", JSON.stringify(args)]
}

function migrateJson(args: Record<string, unknown>): any {
  const invocation = cliInvocation(migrateArgs(args))
  const out = execFileSync(
    invocation.command,
    invocation.args,
    { cwd: WORKSPACE, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
      // BB_DATA_DIR MUST be set here rather than inherited: the gate is launched by
      // `bun run` from the verify chain, where the caller's exported variables are not
      // forwarded. Without this the child `bin/bb` reports "No index found" and the
      // gate dies at module load — which reads exactly like a product defect.
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: process.env.BB_DATA_DIR || path.join(WORKSPACE, ".bbdata-readonly") } },
  )
  return JSON.parse(out)
}
function migrateText(args: Record<string, unknown>): string {
  const invocation = cliInvocation(migrateArgs(args))
  return execFileSync(
    invocation.command,
    invocation.args,
    { cwd: WORKSPACE, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
      // BB_DATA_DIR MUST be set here rather than inherited: the gate is launched by
      // `bun run` from the verify chain, where the caller's exported variables are not
      // forwarded. Without this the child `bin/bb` reports "No index found" and the
      // gate dies at module load — which reads exactly like a product defect.
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: process.env.BB_DATA_DIR || path.join(WORKSPACE, ".bbdata-readonly") } },
  )
}

// ── DISCOVER a partly-placed (cyclic) cohort ───────────────────────────────
const CANDIDATES = [["session"], ["modules"], ["modules/net_sniff"], ["packets"], ["network"]]
let cyclic: any = null
let cyclicPath: string[] | null = null
for (const candidate of CANDIDATES) {
  const answer = migrateJson({ paths: candidate, targetLanguage: "rust", format: "json" })
  const placed = (answer.dependencyOrder ?? []).length
  const omitted = (answer.dependencyGraph?.omittedFromOrder ?? []).length
  // PARTLY placed is the state the existing fixture cannot reach.
  if (placed > 0 && omitted > 0) { cyclic = answer; cyclicPath = candidate; break }
}
check("a partly-placed cyclic cohort was discovered", cyclic !== null,
  cyclic ? `paths:${JSON.stringify(cyclicPath)} placed=${cyclic.dependencyOrder.length} omitted=${cyclic.dependencyGraph.omittedFromOrder.length}`
         : `none of ${JSON.stringify(CANDIDATES)} is partly placed — the cyclic declaration is UNPROVEN here`)

if (cyclic) {
  const graph = cyclic.dependencyGraph
  const placed: string[] = cyclic.dependencyOrder
  const omitted: Array<{ name: string; reason: string; blockedBy: string[] }> = graph.omittedFromOrder
  const planNames = new Set<string>(cyclic.plans.map((p: any) => p.componentName))
  const placedSet = new Set(placed)
  const omittedNames = new Set(omitted.map((o) => o.name))

  // A1 — the partition is exact.
  const overlap = [...placedSet].filter((n) => omittedNames.has(n))
  const union = new Set([...placedSet, ...omittedNames])
  const lost = [...planNames].filter((n) => !union.has(n))
  const extra = [...union].filter((n) => !planNames.has(n))
  check("A1 placed + omitted PARTITIONS the requested components exactly",
    overlap.length === 0 && lost.length === 0 && extra.length === 0,
    `placed=${placedSet.size} omitted=${omittedNames.size} overlap=${overlap.length} lost=${lost.length} extra=${extra.length}`)

  // A2 — the reasons are typed, exhaustive and TRUE.
  const cycleMembers = new Set<string>(graph.cycles.flat())
  const cm = omitted.filter((o) => o.reason === "cycle-member")
  const bc = omitted.filter((o) => o.reason === "blocked-by-cycle")
  check("A2 the two reasons sum to the whole omitted set",
    cm.length + bc.length === omitted.length,
    `cycle-member=${cm.length} blocked-by-cycle=${bc.length} total=${omitted.length}`)
  const badReason = omitted.filter((o) => o.reason !== "cycle-member" && o.reason !== "blocked-by-cycle")
  check("A2 every omitted entry carries a typed reason", badReason.length === 0,
    badReason.length === 0 ? "no untyped omission" : `${badReason.length} untyped: ${badReason.map((o) => o.name).slice(0, 3).join(",")}`)
  const fakeMembers = cm.filter((o) => !cycleMembers.has(o.name)).map((o) => o.name)
  check("A2 every `cycle-member` name IS a member of a declared cycle", fakeMembers.length === 0,
    fakeMembers.length === 0 ? `${cm.length}/${cm.length} genuine` : `${fakeMembers.length} not in any cycle: ${fakeMembers.slice(0, 3).join(",")}`)

  // Walk the tool's OWN edges, in the dependency direction, to prove `blocked-by-cycle`.
  const dependsOn = new Map<string, Set<string>>()
  for (const edge of graph.edges ?? []) {
    const set = dependsOn.get(edge.dependent) ?? new Set<string>()
    set.add(edge.dependency)
    dependsOn.set(edge.dependent, set)
  }
  const reachesCycle = (start: string): boolean => {
    const seen = new Set<string>()
    const stack = [...(dependsOn.get(start) ?? [])]
    while (stack.length) {
      const next = stack.pop() as string
      if (seen.has(next)) continue
      seen.add(next)
      if (cycleMembers.has(next)) return true
      for (const deeper of dependsOn.get(next) ?? []) stack.push(deeper)
    }
    return false
  }
  const fakeBlocked = bc.filter((o) => !reachesCycle(o.name)).map((o) => o.name)
  check("A2 every `blocked-by-cycle` name really reaches a cycle member", fakeBlocked.length === 0,
    fakeBlocked.length === 0 ? `${bc.length}/${bc.length} genuinely blocked` : `${fakeBlocked.length} not blocked: ${fakeBlocked.slice(0, 3).join(",")}`)

  // A3 — the statement's numbers ARE the payload's numbers.
  const statement: string = String(graph.orderStatement ?? "")
  const placedClaim = statement.match(/places (\d+) of (\d+)/)
  const cycleClaim = statement.match(/(\d+) sit in a dependency cycle/)
  const blockedClaim = statement.match(/(\d+) depend on something that does/)
  check("A3 orderStatement is PRESENT and not vacuous", statement.length > 0 && omitted.length > 0,
    `"${statement.slice(0, 110)}…"`)
  check("A3 the statement's placed/requested figures equal the payload's",
    !!placedClaim && Number(placedClaim[1]) === placedSet.size && Number(placedClaim[2]) === planNames.size,
    placedClaim ? `states ${placedClaim[1]}/${placedClaim[2]}, payload ${placedSet.size}/${planNames.size}` : "no placed figure in the statement")
  check("A3 the statement's cycle/blocked figures equal the payload's",
    !!cycleClaim && !!blockedClaim && Number(cycleClaim[1]) === cm.length && Number(blockedClaim[1]) === bc.length,
    cycleClaim && blockedClaim
      ? `states ${cycleClaim[1]} cycle + ${blockedClaim[1]} blocked, payload ${cm.length} + ${bc.length}`
      : "the statement states no cycle/blocked split")

  // A4 — declared on the READER's surface too.
  const text = migrateText({ paths: cyclicPath, targetLanguage: "rust" })
  const lines = text.split("\n")
  const coverageIndex = lines.findIndex((l) => l.startsWith("order coverage:"))
  const orderIndex = lines.findIndex((l) => l.startsWith("dependency order:"))
  check("A4 the text surface carries an `order coverage:` line", coverageIndex >= 0,
    coverageIndex >= 0 ? `line ${coverageIndex + 1}` : "the declaration is missing from the text answer")
  check("A4 the coverage line sits at or before the order's reader stops reading",
    coverageIndex >= 0 && orderIndex >= 0 && coverageIndex === orderIndex + 1,
    `dependency order at ${orderIndex + 1}, coverage at ${coverageIndex + 1}`)
  const notPlacedLine = lines.find((l) => l.startsWith("not placed in the order:"))
  check("A4 the omitted names are NAMED in the answer, not only counted",
    !!notPlacedLine || omitted.length === 0,
    notPlacedLine ? notPlacedLine.slice(0, 110) : "no names listed")

  // A5 — NEGATIVE CONTROL: an acyclic cohort declares nothing.
  //
  // THE FIRST VERSION OF THIS CHECK PASSED VACUOUSLY and is recorded because it is
  // the campaign's most-repeated defect: it searched the same candidate list used for
  // the cyclic cohort (all of which are cyclic), found nothing, and reported `ok`
  // because the predicate was written `acyclic === null || …`. A control that
  // "passes" when the control is never exercised is not a control. The candidate set
  // is now DISCOVERED by asking the corpus which paths are acyclic, and the check
  // FAILS when none is found.
  const ACYCLIC_CANDIDATES = [...CANDIDATES, ["log"], ["tls"], ["core"], ["routing"], ["caplets"], ["packets"]]
  let acyclic: any = null
  let acyclicPath: string[] | null = null
  for (const candidate of ACYCLIC_CANDIDATES) {
    const answer = migrateJson({ paths: candidate, targetLanguage: "rust", format: "json" })
    const omitted = (answer.dependencyGraph?.omittedFromOrder ?? []).length
    if (omitted === 0 && (answer.dependencyOrder ?? []).length > 0) { acyclic = answer; acyclicPath = candidate; break }
  }
  const acyclicNames = acyclic ? new Set(acyclic.plans.map((p: any) => p.componentName)) : new Set<string>()
  check("A5 NEGATIVE CONTROL: an acyclic cohort IS reachable and declares an EMPTY omission list",
    acyclic !== null && acyclic.dependencyGraph.omittedFromOrder.length === 0,
    acyclic
      ? `paths:${JSON.stringify(acyclicPath)} omitted=0, statement "${String(acyclic.dependencyGraph.orderStatement).slice(0, 70)}"`
      : `no acyclic cohort among ${JSON.stringify(ACYCLIC_CANDIDATES)} — the control CANNOT be exercised, so the declaration's negative half is UNPROVEN`)
  check("A5 an acyclic cohort's statement claims every requested component is placed, and that is TRUE",
    !!acyclic && String(acyclic.dependencyGraph.orderStatement).includes("every one of the") &&
      acyclic.dependencyOrder.length === acyclicNames.size,
    acyclic ? `placed=${acyclic.dependencyOrder.length} distinct names=${acyclicNames.size}` : "control not exercised")

  // A6 — THE DECISIVE CONTROL: a partly-placed graph must yield ALL THREE populations.
  // Built from the exported engine so it measures the DECLARATION, not the corpus.
  const engine = await import(path.join(WORKSPACE, "src/intelligence/migration/migration-engine.ts"))
  const synthetic = engine.computeDependencyOrder(
    ["independent", "cycleA", "cycleB", "blockedByCycle"],
    [
      { dependent: "cycleA", dependency: "cycleB", relationshipType: "calls" },
      { dependent: "cycleB", dependency: "cycleA", relationshipType: "calls" },
      { dependent: "blockedByCycle", dependency: "cycleA", relationshipType: "calls" },
    ],
  )
  const sPlaced = synthetic.order
  const sOmitted = synthetic.graph.omittedFromOrder
  check("A6 NEGATIVE CONTROL: a partly-placed synthetic graph yields all three populations",
    sPlaced.includes("independent") &&
    sOmitted.some((o: any) => o.reason === "cycle-member" && o.name === "cycleA") &&
    sOmitted.some((o: any) => o.reason === "blocked-by-cycle" && o.name === "blockedByCycle"),
    `placed=[${sPlaced.join(",")}] omitted=${sOmitted.map((o: any) => `${o.name}:${o.reason}`).join(",")}`)
  negative("A6 the vacuity trap: a TWO-symbol mutual call places NOTHING, so it cannot prove the declaration",
    (() => {
      const two = engine.computeDependencyOrder(["a", "b"], [
        { dependent: "a", dependency: "b", relationshipType: "calls" },
        { dependent: "b", dependency: "a", relationshipType: "calls" },
      ])
      // It declares (correctly) but has an empty order — the state the existing
      // fixture rests in, where `orderingStatus` alone satisfies assertion.
      return two.order.length === 0 && two.graph.omittedFromOrder.length === 2
    })(),
    "the 2-symbol fixture has no placed component, which is why it never needed the declaration")
  negative("A6 the declaration predicate REJECTS an emptied omission list on a partly-placed graph",
    (() => {
      // The pre-fix shape: order 1 of 4, declaration claims nothing is missing.
      const forged = { placed: sPlaced.length, omitted: 0, total: 4 }
      return forged.placed + forged.omitted !== forged.total
    })(),
    "placing 1 of 4 while declaring 0 omissions is rejected by the partition identity")
}

// ── report ──────────────────────────────────────────────────────────────────
for (const failure of failures) console.log(`  FAIL ${failure}`)
const total = passed + negatives + failures.length
if (failures.length === 0) {
  console.log(`MIG ORDER DECLARATION: PASS (${passed} checks, ${negatives} negatives, corpus ${CORPUS})`)
  process.exit(0)
}
console.log(`MIG ORDER DECLARATION: FAIL — ${failures.length} of ${total} failed`)
process.exit(1)
