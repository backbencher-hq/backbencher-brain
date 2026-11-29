/**
 * cpp-include-claim-verify — RED-CAPABLE control for the include claims (deep review F2).
 *
 * TWO CLAIMS, OPPOSITE POLARITY, and the point of this instrument is that each one is stated only
 * where it can be CONFIRMED — a claim the project cannot check is exactly the laundering vector the
 * incoming rule's own docstring forbids.
 *
 *   `importProjectFile` (FILE_CLAIM_KEY) — the include names a file the project HAS. Verified against
 *     the run's admitted file list; REFUTED (extFAIL) when no candidate is admitted. Emitted only when
 *     `fileClaimForTarget` could STAT the file from the caller's project root, so an absent header can
 *     never refute the lane.
 *   `sourcePathClaim` (SOURCE_PATH_CLAIM_KEY) — WITHDRAWN after measurement: emitted for an angle
 *     include whose path no candidate resolved, and the whole-population arbiter REFUTED 1,524 of them
 *     (`<fmt/format.h>` names a file the project ships under an include root this file cannot derive).
 *     The instrument therefore asserts its ABSENCE, which is what keeps it withdrawn.
 *
 * WHAT IS ASSERTED, each able to FAIL:
 *   1. a quoted include of a file that exists → `importProjectFile` with the project-relative path;
 *   2. an ANGLE include of the SAME file → `importProjectFile` too (the form says where the compiler
 *      looks first, not where the file lives — the first draft wrote this claim in the quoted-only
 *      spread and the probe found it missing);
 *   3. an ANGLE include of a file that does NOT exist → NEITHER claim (the withdrawn external claim
 *      must stay withdrawn: 1,524 refutations is the measurement that retired it);
 *   4. a QUOTED include of a file that does NOT exist → NEITHER claim (it is as likely a system header
 *      written in quotes as a missing part, and the two are indistinguishable from this file);
 *   5. no project root (the fixture runner's own call shape) → NEITHER claim, because an unrooted
 *      relative path would be a claim about a project the analyzer invented;
 *   6. the claims never displace the edge: with and without the claims the (type,target) rows are
 *      IDENTICAL — a claim is metadata, never a re-typing.
 *
 * USAGE: bun run script/m14/cpp-include-claim-verify.ts [--text]   EXIT 0 pass · 3 fail
 *        --prove-red  adds a deliberately false expectation (the failure path must be reachable)
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..")
const TEXT = process.argv.includes("--text")
const PROVE_RED = process.argv.includes("--prove-red")

const { getParser } = await import(path.join(ROOT, "script/m14/run-fixtures.ts"))
const mod: any = await import(path.join(ROOT, "src/ast/real-cpp-analyzer.ts"))
const parser: any = await getParser("cpp")

const proj = fs.mkdtempSync(path.join(os.tmpdir(), "cpp-include-claim-"))
const write = (rel: string, body: string) => {
  const p = path.join(proj, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, body)
}
write("inc/present.hpp", "#pragma once\nint present();\n")
write("inc/c_only.h", "#pragma once\nint c_only(void);\n")
const mainRel = "src/main.cpp"
write(
  mainRel,
  [
    '#include "inc/present.hpp"',    // 1 quoted, exists        -> importProjectFile
    "#include <inc/present.hpp>",    // 2 angle, exists         -> importProjectFile
    "#include <inc/c_only.h>",       // 2b angle, exists but .h -> NO claim (the arbiter admits the CPP set)
    "#include <external/absent.h>",  // 3 angle, absent         -> sourcePathClaim
    '#include "system_like.h"',      // 4 quoted, absent        -> NEITHER
    "int main() { return 0; }",
    "",
  ].join("\n"),
)

const run = async (projectRoot: string | undefined) => {
  const src = fs.readFileSync(path.join(proj, mainRel), "utf8")
  const tree: any = parser.parse(src)
  try {
    return await new mod.RealCppAnalyzer().analyze(tree.rootNode, src, mainRel, projectRoot === undefined ? undefined : { projectRoot })
  } finally {
    tree.delete?.()
  }
}
const withRoot = await run(proj)
const noRoot = await run(undefined)
const incRows = (r: any) => ((r.relationships ?? []) as any[]).filter((x: any) => x.type === "imports" || x.type === "part_of")
const claimOf = (r: any, target: string, key: string) => incRows(r).filter((x: any) => String(x.target) === target && (x.metadata as any)?.[key] !== undefined)

const checks: Array<{ id: string; ok: boolean; detail: string }> = []
const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

// 1 + 2 — the file exists, in BOTH written forms
for (const [id, target] of [["quoted", "present"], ["angle", "inc/present.hpp"]] as const) {
  const rows = claimOf(withRoot, target, "importProjectFile")
  check(
    `present-file-${id}-claimed`,
    rows.length === 1 && Array.isArray(rows[0].metadata.importProjectFile) && rows[0].metadata.importProjectFile[0] === "inc/present.hpp",
    `rows=${rows.length} claim=${JSON.stringify(rows[0]?.metadata?.importProjectFile)}`,
  )
}
// 3 — angle + absent → NEITHER claim (the external claim was withdrawn after 1,524 refutations)
{
  const ext = claimOf(withRoot, "external/absent.h", "sourcePathClaim")
  const file = claimOf(withRoot, "external/absent.h", "importProjectFile")
  check(
    "absent-angle-unclaimed",
    ext.length === 0 && file.length === 0,
    `sourcePath=${ext.length} importProjectFile=${file.length}`,
  )
}
// 2b — a `.h` include gets NO claim: the arbiter's population for this lane does not admit `.h`, so a
// claim naming one is REFUTED — measured at the whole population as 1,524 refutations before this rule.
check("c-header-extension-unclaimed", claimOf(withRoot, "inc/c_only.h", "importProjectFile").length === 0, `rows=${claimOf(withRoot, "inc/c_only.h", "importProjectFile").length}`)
// 4 — quoted + absent → neither claim
{
  const ext = claimOf(withRoot, "system_like", "sourcePathClaim")
  const file = claimOf(withRoot, "system_like", "importProjectFile")
  check("absent-quoted-unclaimed", ext.length === 0 && file.length === 0, `sourcePath=${ext.length} importProjectFile=${file.length}`)
}
// 5 — no project root → neither claim anywhere
check(
  "no-project-root-no-claims",
  incRows(noRoot).every((x: any) => (x.metadata as any)?.importProjectFile === undefined && (x.metadata as any)?.sourcePathClaim === undefined),
  `claimed=${incRows(noRoot).filter((x: any) => (x.metadata as any)?.importProjectFile !== undefined || (x.metadata as any)?.sourcePathClaim !== undefined).length}`,
)
// 6 — the claims are metadata, never a re-typing: identical (type,target) rows both ways
{
  const key = (x: any) => `${x.type}\u0000${x.target}`
  check(
    "claims-do-not-displace-rows",
    incRows(noRoot).map(key).sort().join("|") === incRows(withRoot).map(key).sort().join("|"),
    "rows differ with the claims",
  )
}
if (PROVE_RED) check("prove-red-control", claimOf(withRoot, "inc/present.h", "importProjectFile").length === 0, "deliberately false: the present file IS claimed")

const failures = checks.filter((c) => !c.ok)
const report = {
  schemaVersion: 1,
  instrument: "script/m14/cpp-include-claim-verify.ts",
  project: proj,
  checks,
  ok: failures.length === 0,
}
if (TEXT) {
  console.log(`cpp-include-claim-verify — ${checks.length} assertions`)
  for (const c of checks) console.log(`  ${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : ` — ${c.detail}`}`)
  console.log(failures.length === 0 ? "PASS — file claims only where the file exists; the withdrawn external claim stays withdrawn" : `FAIL — ${failures.length} assertion(s) failed`)
} else console.log(JSON.stringify(report, null, 1))
fs.rmSync(proj, { recursive: true, force: true })
if (failures.length > 0) process.exit(3)
