// FALSIFIER for the scala ARM 3 control-open defect (185 wrongly-bound rows).
//
// THE CLAIM THIS FILE TESTS (see PATCH-arm3-leaf-collision.md):
//   1. the analyzer PUBLISHES the external disposition on a platform-rooted import
//      (`isExternalTarget` from `certifyScalaStdlibExternals`) — without it the guard has no input;
//   2. the resolver REFUSES to bind a row carrying that claim (`externalClaimGuardSql` in
//      `import-resolution.ts`, applied at the r1/r3 arms in `parallel-indexer.ts`);
//   3. CONTROL — the guard must NOT touch an unclaimed row, or a DECLARED name stops binding and
//      ARM 1 of the oracle goes red. Mechanically: the guard must be NULL-SAFE (`IS NOT 1`, which is
//      TRUE for a missing key) and must be ANDed onto a `target_symbol_id IS NULL` predicate, never
//      used as the sole/positive test.
//
// EXIT CODES
//   0  every check passed (the patch is in place)
//   1  RED — the patch is absent/reverted, so the defect class is live again
//   2  the checker itself could not read a file it must read
//
// `--expect=unpatched` inverts the verdict for the pre-patch state (exit 0 = RED as expected), so a
// reviewer can prove this falsifier is bound to real code rather than to its own optimism.
//
//   npx tsx validation/second-lanes/scala/verify-arm3-control.ts
//   npx tsx validation/second-lanes/scala/verify-arm3-control.ts --expect=unpatched
import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"

// ESM: `__dirname` does not exist under tsx's ESM loader.
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, "../../..")
const expectUnpatched = process.argv.includes("--expect=unpatched")

type Check = { name: string; ok: boolean; detail: string }
const checks: Check[] = []

function read(rel: string): string | null {
  try {
    return fs.readFileSync(path.join(ROOT, rel), "utf8")
  } catch {
    return null
  }
}

const analyzersrc = read("src/ast/real-scala-analyzer.ts")
const resolution = read("src/ast/import-resolution.ts")
const indexer = read("src/ast/parallel-indexer.ts")

if (analyzersrc === null || resolution === null || indexer === null) {
  const missing = [
    ["src/ast/real-scala-analyzer.ts", analyzersrc],
    ["src/ast/import-resolution.ts", resolution],
    ["src/ast/parallel-indexer.ts", indexer],
  ]
    .filter(([, s]) => s === null)
    .map(([p]) => p)
  console.error(`UNREADABLE (2): ${missing.join(", ")}`)
  process.exit(2)
}

// ── CHECK 1 — the analyzer still publishes the claim the guard consumes ──────────────────────────
const hasStdlibCert = /certifyScalaStdlibExternals/.test(analyzersrc)
const stampsClaim = /md\.isExternalTarget\s*=\s*true/.test(analyzersrc)
checks.push({
  name: "1 analyzer publishes isExternalTarget (scala-stdlib)",
  ok: hasStdlibCert && stampsClaim,
  detail: `certifyScalaStdlibExternals=${hasStdlibCert} md.isExternalTarget=true=${stampsClaim}`,
})

// ── CHECK 2 — the guard exists AND is applied at the two arm sites that mis-bind ─────────────────
const guardDef = /function externalClaimGuardSql\s*\(/.test(resolution)
const guardRefs = (resolution.match(/externalClaimGuardSql\(/g) ?? []).length - 1 // minus the definition
const armSites = /externalClaimGuardSql\(/.test(indexer)
checks.push({
  name: "2 guard defined + ANDed into resolver arms",
  ok: guardDef && guardRefs >= 1 && armSites,
  detail: `defined=${guardDef} import-resolution uses=${Math.max(0, guardRefs)} parallel-indexer uses=${armSites}`,
})

// ── CHECK 3 — CONTROL: an UNCLAIMED row still binds (guard is NULL-safe, never a positive test) ──
// `IS NOT 1` is TRUE when the key is absent, so a row with no claim passes through. `= 0` would
// exclude every unclaimed row and would break ARM 1 (a DECLARED name must still bind).
const guardBody = (() => {
  const m = /function externalClaimGuardSql\s*\([^)]*\)[^{]*\{([\s\S]*?)\n\}/.exec(resolution)
  return m ? m[1]! : ""
})()
const nullSafe = /IS NOT 1/.test(guardBody) && !/=\s*0\b/.test(guardBody)
const anchoredOnUnbound = /target_symbol_id IS NULL[\s\S]{0,200}externalClaimGuardSql\(/.test(resolution) ||
  /externalClaimGuardSql\([\s\S]{0,400}target_symbol_id IS NULL/.test(resolution)
checks.push({
  name: "3 CONTROL: unclaimed rows still bind (NULL-safe guard, anchored on unbound rows)",
  ok: nullSafe && anchoredOnUnbound,
  detail: `NULL-safe(IS NOT 1, no = 0)=${nullSafe} anchored on target_symbol_id IS NULL=${anchoredOnUnbound}`,
})

let failed = 0
for (const c of checks) {
  console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}\n      ${c.detail}`)
  if (!c.ok) failed++
}

const patched = failed === 0
const code = expectUnpatched ? (patched ? 1 : 0) : patched ? 0 : 1
console.log(
  `\nARM 3 control-open guard: ${patched ? "PRESENT (patch applied)" : "ABSENT (patch reverted/unapplied)"}` +
    ` -> ${code === 0 ? "GREEN" : "RED"}` +
    `   [${failed}/${checks.length} checks failed]`,
)
console.log(
  patched
    ? "Expected after the patch: ARM 3 wrongly-bound falls from 185 toward 0 and ARM 1 (declared names) does not move."
    : "Expected NOW: oracle reports ARM 3 2157 decided / 185 WRONGLY bound — this file is the RED that the patch turns green.",
)
process.exit(code)
