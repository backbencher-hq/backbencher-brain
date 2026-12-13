// ─────────────────────────────────────────────────────────────────────────────
// GATE — MIG-010 / MIG-011: bb_migrate must not state two different numbers for
// one measured fact, and must not rename one quantity as another.
//
// WHY THIS GATE EXISTS
//   The sweep found the SAME payload contradicting itself twice over:
//
//   MIG-011  `imports.unmapped` counted SPECIFIERS while `unmappedLibraries`
//            (and the sentence that quotes both) counted LIBRARIES. A file
//            importing `github.com/evilsocket/islazy/log` and
//            `github.com/evilsocket/islazy/tui` canonicalizes both to `islazy`,
//            so one plan said `unmapped: 2`, `unmappedLibraries: ["islazy"]`,
//            the provenance note read "2 do NOT (islazy)" and the SAME plan's
//            riskAssessment read "1 third-party library has no registered
//            equivalence". Measured on bettercap `paths:["session"]`:
//            35 of 100 plans carried the contradiction.
//
//   MIG-010  The text header printed `missingMappingCount` — a count of charged
//            (file, library) PAIRS — as "N third-party libraries have no
//            registered mapping". On the same cohort that printed "4 third-party
//            libraries" for a corpus importing exactly TWO (`islazy`, `readline`).
//            A reader budgeting research tasks from that line plans twice the
//            work there is.
//
// WHAT IT ASSERTS (all measured from the LIVE payload, not from source text)
//   A1  `imports.unmapped === unmappedLibraries.length` on EVERY plan.
//   A2  `imports.unmappedSpecifiers >= imports.unmapped` and the difference is
//       the dedup — so the raw total is still available, not silently dropped.
//   A3  The risk factor's library count EQUALS the provenance note's library
//       count, for every plan that states one. This is the cross-surface half:
//       two surfaces quoting one fact must quote the same number (§0.8b).
//   A4  The text header's library figure equals the number of DISTINCT libraries
//       in the payload, and the charged-pair figure equals
//       `methodology.missingMappingCount` — the sentence names both quantities
//       and each equals what it claims.
//   A5  NEGATIVE CONTROL: on a cohort importing the SAME library from several
//       sub-packages, `unmapped` must be 1 and `unmappedSpecifiers` must be > 1.
//       This is the case a fix that simply stopped counting could pass A1 with.
//
// MODES: the corpus is passed as argv[2] (default bettercap). Nothing is
// hardcoded about the library names — they are discovered from the payload, so
// the gate runs on any corpus instead of stopping when one drifts (the ANLZ-016
// lesson).
// ─────────────────────────────────────────────────────────────────────────────

import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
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
const EVIDENCE = path.join(WORKSPACE, "validation/tools/bb_migrate/evidence")
const TMP = mkdtempSync(path.join(EVIDENCE, ".mig-import-accounting-"))

type Failure = { id: string; message: string }
const failures: Failure[] = []
const checks: string[] = []
const negatives: string[] = []

function check(id: string, ok: boolean, detail: string) {
  if (ok) checks.push(`ok: ${id} — ${detail}`)
  else failures.push({ id, message: detail })
}
function negative(id: string, ok: boolean, detail: string) {
  // A negative asserts a PREDICATE REJECTS a wrong input. It is recorded
  // separately so a gate that only ever says "ok" cannot hide behind them.
  if (ok) negatives.push(`ok: ${id} [negative] — ${detail}`)
  else failures.push({ id: `${id} [negative]`, message: detail })
}

// PORTABLE CLI INVOCATION — see the same helper in verify-mig-order-declaration.ts.
// Under `bun run` (how the verify chain launches this gate) `bin/bb` is executed by
// bun's runtime and cannot load the compiled ESM dist CLI, reporting "No index found";
// drive the SOURCE entry instead, as the repository's own e2e gate does.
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

function runMigrate(args: Record<string, unknown>): any {
  const invocation = cliInvocation(migrateArgs(args))
  const out = execFileSync(
    invocation.command,
    invocation.args,
    {
      cwd: WORKSPACE,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: process.env.BB_DATA_DIR || path.join(WORKSPACE, ".bbdata-readonly") },
    },
  )
  return { json: JSON.parse(out), text: out }
}

function runMigrateText(args: Record<string, unknown>): string {
  const invocation = cliInvocation(migrateArgs(args))
  return execFileSync(
    invocation.command,
    invocation.args,
    {
      cwd: WORKSPACE,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: process.env.BB_DATA_DIR || path.join(WORKSPACE, ".bbdata-readonly") },
    },
  )
}

// ── the live payload ────────────────────────────────────────────────────────
const RESPONSE = runMigrate({ paths: ["session"], targetLanguage: "rust", format: "json" })
const payload = RESPONSE.json
const plans: any[] = payload.plans ?? []
check("payload is non-empty", plans.length > 0, `${plans.length} plan(s) from ${CORPUS}`)

// A1 — one library count, everywhere.
const disagreeing = plans.filter((p) => {
  const ip = p?.dependencyProvenance?.imports
  return !ip || !Array.isArray(ip.unmappedLibraries) || ip.unmapped !== ip.unmappedLibraries.length
})
check(
  "A1 imports.unmapped equals unmappedLibraries.length on every plan",
  disagreeing.length === 0,
  disagreeing.length === 0
    ? `${plans.length}/${plans.length} plans agree`
    : `${disagreeing.length} plan(s) disagree, e.g. ${JSON.stringify(disagreeing[0]?.dependencyProvenance?.imports?.unmapped)} vs ${JSON.stringify(disagreeing[0]?.dependencyProvenance?.imports?.unmappedLibraries)}`,
)

// A2 — the raw specifier total survives.
const badRaw = plans.filter((p) => {
  const ip = p?.dependencyProvenance?.imports
  return typeof ip?.unmappedSpecifiers !== "number" || ip.unmappedSpecifiers < ip.unmapped
})
check(
  "A2 unmappedSpecifiers is published and is >= unmapped",
  badRaw.length === 0,
  badRaw.length === 0 ? "raw specifier total available on every plan" : `${badRaw.length} plan(s) lack a valid unmappedSpecifiers`,
)

// A3 — the two surfaces that quote the library count must quote the SAME number.
function libraryCountFromRiskFactor(factors: string[]): number | null {
  for (const factor of factors ?? []) {
    const head = factor.split(" ")[0]
    const n = Number(head)
    if (Number.isFinite(n) && factor.includes("third-party librar")) return n
  }
  return null
}
function libraryCountFromNote(note: string): number | null {
  // The sentence that quotes the library count, in BOTH grammatical spellings the
  // engine actually emits: "N do NOT (…)" plural and "N does NOT (…)" singular.
  // The first version of this parser matched only the plural, so it returned null
  // for every plan in a single-library cohort and A3 passed on an EMPTY list.
  // That is a gate that cannot fail — caught by A3's own negative control, which
  // is exactly what negatives are for.
  for (const marker of [" does NOT (", " do NOT ("]) {
    const at = note.indexOf(marker)
    if (at < 0) continue
    const before = note.slice(0, at)
    const lastSpace = before.lastIndexOf(" ")
    const token = before.slice(lastSpace + 1)
    const n = Number(token)
    if (Number.isFinite(n)) return n
  }
  return null
}
const crossSurface = plans
  .map((p) => ({
    id: p.symbolId,
    risk: libraryCountFromRiskFactor(p?.riskAssessment?.factors ?? []),
    note: libraryCountFromNote(String(p?.dependencyProvenance?.note ?? "")),
    actual: p?.dependencyProvenance?.imports?.unmapped,
  }))
  .filter((row) => row.risk !== null && row.note !== null)
const crossBad = crossSurface.filter((row) => row.risk !== row.note || row.note !== row.actual)
check(
  "A3 risk factor, provenance note and imports.unmapped state ONE count",
  crossBad.length === 0,
  crossBad.length === 0
    ? `${crossSurface.length} plan(s) state the count on both surfaces and all agree`
    : `${crossBad.length} plan(s) disagree, e.g. risk=${crossBad[0].risk} note=${crossBad[0].note} imports.unmapped=${crossBad[0].actual}`,
)
negative(
  "A3 the cross-surface predicate rejects a plan whose note overcounts",
  (() => {
    // Take a plan that STATES the count, and rewrite only the note's figure to one
    // higher. The predicate must notice that the note and the risk factor now
    // disagree. (The first version rewrote the plural "N do NOT" spelling, which a
    // single-library cohort never contains, so it changed nothing and the negative
    // could not fire.)
    const spoiled = plans
      .map((p) => ({
        risk: libraryCountFromRiskFactor(p?.riskAssessment?.factors ?? []),
        note: libraryCountFromNote(String(p?.dependencyProvenance?.note ?? "")),
        raw: String(p?.dependencyProvenance?.note ?? ""),
      }))
      .filter((row) => row.risk !== null && row.note !== null)
      .map((row) => {
        const marker = row.note === 1 ? "1 does NOT (" : "1 do NOT ("
        const replacement = row.note === 1 ? "9 does NOT (" : "9 do NOT ("
        const tampered = row.raw.split(marker).join(replacement).split("1 do NOT (").join("9 do NOT (")
        return { risk: row.risk, note: libraryCountFromNote(tampered) }
      })
    return spoiled.length > 0 && spoiled.some((r) => r.risk !== r.note)
  })(),
  "rewriting the note's count while the risk factor keeps the real one is detected",
)

// A4 — the text header names BOTH quantities and each is the figure it claims.
const text = runMigrateText({ paths: ["session"], targetLanguage: "rust" })
const headerLine = text.split("\n").find((line) => line.startsWith("methodology:")) ?? ""
const declaredLibraries = new Set<string>()
for (const p of plans) for (const lib of p?.dependencyProvenance?.imports?.unmappedLibraries ?? []) declaredLibraries.add(lib)
const headerLibraryMatch = headerLine.match(/(\d+) distinct third-party librar/)
const headerPairMatch = headerLine.match(/charged as (\d+) \(file, library\) pair/)
check(
  "A4 the header's distinct-library figure equals the payload's distinct libraries",
  !!headerLibraryMatch && Number(headerLibraryMatch[1]) === declaredLibraries.size,
  headerLibraryMatch
    ? `header says ${headerLibraryMatch[1]}, payload holds ${declaredLibraries.size} distinct (${[...declaredLibraries].sort().join(", ")})`
    : `the header states no distinct-library figure: ${headerLine.slice(0, 200)}`,
)
check(
  "A4 the header's charged-pair figure equals methodology.missingMappingCount",
  !!headerPairMatch && Number(headerPairMatch[1]) === payload.methodology?.missingMappingCount,
  headerPairMatch
    ? `header says ${headerPairMatch[1]}, methodology.missingMappingCount is ${payload.methodology?.missingMappingCount}`
    : `the header states no charged-pair figure: ${headerLine.slice(0, 200)}`,
)
negative(
  "A4 the header predicate rejects the pre-fix sentence",
  (() => {
    // The exact pre-fix wording: "N third-party libraries have no registered mapping".
    const preFix = "methodology: base=400h relationships=630h missing-mappings=24h  (4 third-party libraries have no registered mapping; each needs a target-language equivalent chosen by a human)"
    const libMatch = preFix.match(/(\d+) distinct third-party librar/)
    return !libMatch
  })(),
  "a sentence that calls the charged-pair count a library count does not satisfy A4",
)

// A5 — NEGATIVE CONTROL: the dedup is real, not a disabled counter.
const withDedup = plans.find((p) => (p?.dependencyProvenance?.imports?.unmappedSpecifiers ?? 0) > (p?.dependencyProvenance?.imports?.unmapped ?? 0))
check(
  "A5 a library imported as several sub-packages is counted once, and the specifiers are still visible",
  !!withDedup,
  withDedup
    ? `${withDedup.sourceFile}: unmapped=${withDedup.dependencyProvenance.imports.unmapped} library name(s) from ${withDedup.dependencyProvenance.imports.unmappedSpecifiers} unmapped specifier(s)`
    : "no plan in this cohort deduplicates a library, so the dedup is UNPROVEN here",
)

// ── report ──────────────────────────────────────────────────────────────────
for (const line of checks) console.log(`  ${line}`)
for (const line of negatives) console.log(`  ${line}`)
for (const failure of failures) console.log(`  FAIL ${failure.id}: ${failure.message}`)
const total = checks.length + negatives.length + failures.length
if (failures.length === 0) {
  console.log(`MIG IMPORT ACCOUNTING: PASS (${checks.length} checks, ${negatives.length} negatives, corpus ${CORPUS})`)
  process.exit(0)
}
console.log(`MIG IMPORT ACCOUNTING: FAIL — ${failures.length} of ${total} failed`)
process.exit(1)
