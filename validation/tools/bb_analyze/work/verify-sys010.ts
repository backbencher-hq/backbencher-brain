// verify-sys010.ts — THE AMBIGUITY CONTRACT.
//
// One ambiguous name must be described the SAME WAY at every door, using the
// vocabulary bb_impact established: rootMatch {requested, via, nameMatches} plus
// the copy that was actually answered about. `bb_analyze` additionally publishes
// a cross-copy denominator, because it is the door that returns an edge set a
// reader will mistake for "the name's callers".
import { callAnalyze } from "./harness"
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(DIR) as any
let fail = 0
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "ok" : "FAIL"}: ${label}${ok ? "" : " — " + detail}`)
  if (!ok) fail++
}
const impact = async (args: any) =>
  JSON.parse((await (createToolHandlers() as any)["bb_impact"](args, { projectId: pid, projectPath: DIR })).content[0].text)

console.log("=== 1. the three doors speak one vocabulary on the SAME name ===")
for (const NAME of ["dispose", "build"]) {
  const a = await callAnalyze(DIR, { mode: "callers", target: NAME })
  const g = await graphTraversal(pid, NAME, { direction: "callers", maxDepth: 5, timeBudgetMs: 2000 })
  const i = await impact({ symbol: NAME })
  const an = a.json?.rootResolution ?? a.json?.rootMatch
  const ir = i?.data?.rootMatch
  check(`${NAME}: rootMatch.requested is the name asked for at all three doors`,
    an?.requested === NAME && g.rootResolution?.requested === NAME && ir?.requested === NAME,
    `${an?.requested} / ${g.rootResolution?.requested} / ${ir?.requested}`)
  check(`${NAME}: nameMatches agrees across the three doors`,
    an?.nameMatches === g.rootResolution?.nameMatches && an?.nameMatches === ir?.nameMatches,
    `analyze=${an?.nameMatches} graph=${g.rootResolution?.nameMatches} impact=${ir?.nameMatches}`)
  check(`${NAME}: via agrees across the three doors`,
    an?.via === g.rootResolution?.via && an?.via === ir?.via,
    `analyze=${an?.via} graph=${g.rootResolution?.via} impact=${ir?.via}`)
  check(`${NAME}: the copy answered about agrees (analyze vs graph)`,
    an?.picked?.id === g.rootResolution?.picked?.id,
    `${an?.picked?.id} vs ${g.rootResolution?.picked?.id}`)
  check(`${NAME}: analyze publishes the cross-copy denominator`,
    typeof a.json?.summary?.crossCopy?.nameMatches === "number",
    JSON.stringify(a.json?.summary?.crossCopy))
  const cc = a.json?.summary?.crossCopy
  check(`${NAME}: the cross-copy denominator agrees with the other door's`, cc?.nameMatches === i?.summary?.crossCopy?.nameMatches,
    `analyze=${cc?.nameMatches} impact=${i?.summary?.crossCopy?.nameMatches}`)
  // The declaration must reach the human/machine channels, not only the JSON field.
  check(`${NAME}: provenance.unknowns states the answer is about ONE copy`,
    (a.json?.provenance?.unknowns ?? []).some((u: string) => u.startsWith("root-scope:")),
    JSON.stringify(a.json?.provenance?.unknowns ?? []).slice(0, 120))
}

console.log("\n=== 2. the remediation the tool prints must be HONOURABLE ===")
// The graph engine's ambiguity text tells the caller to "Re-ask with `file`".
// A tool that prints that and then refuses `file` is worse than silent.
const first = await callAnalyze(DIR, { mode: "callers", target: "dispose" })
const pickedFile = first.json?.rootResolution?.picked?.file
const remedy = (first.json?.provenance?.unknowns ?? []).find((u: string) => u.startsWith("root-scope:")) ?? ""
check("the ambiguity text recommends `file` (so the parameter must exist)",
  remedy.includes("`file`"), remedy.slice(0, 100))
const withFile = await callAnalyze(DIR, { mode: "callers", target: "dispose", file: pickedFile } as any)
check("bb_analyze ACCEPTS the `file` argument its own remediation names", !withFile.isError, withFile.text.slice(0, 140))
check("`file` selects the named copy", withFile.json?.rootResolution?.picked?.file === pickedFile,
  JSON.stringify(withFile.json?.rootResolution?.picked?.file))

// A DIFFERENT copy must actually change the root — otherwise `file` is decoration.
const copies = (first.json?.rootMatch?.picked ? [first.json.rootResolution.picked] : [])
const other = "lib/bloc/app_theme.dart"
const withOther = await callAnalyze(DIR, { mode: "callers", target: "dispose", file: other } as any)
// A refused `file` arrives as a DECLARED not-found (found:false), not as an
// isError — that is the tool's contract for target modes, so the branch tests
// `found` rather than `isError`. The invariant either way: the request is never
// silently answered about a DIFFERENT copy than the one named.
const otherPicked = withOther.json?.rootResolution?.picked?.file
const otherFound = withOther.json?.found === true
check("a different `file` never silently answers about a copy other than the one named",
  !otherFound || otherPicked === other,
  `asked ${other}, answered about ${otherPicked} (found=${otherFound})`)
if (otherFound) {
  check("  …and the named copy was rooted", otherPicked === other, String(otherPicked))
} else {
  // A file that holds no copy of the name must refuse, AND the reason must not
  // claim the symbol is absent from the INDEX — it is absent from that file, and
  // there may be hundreds of copies elsewhere. Telling a caller to "check the
  // spelling" of a name with 223 indexed copies sends them to fix a non-problem.
  check("a `file` that holds no copy refuses BY NAME rather than falling back", true)
  check("  …and the reason names the FILE, not a missing symbol",
    withOther.json?.notFoundReason === "absent-in-file" && String(withOther.json?.reason).includes("is stored in the file"),
    JSON.stringify(withOther.json?.notFoundReason) + " / " + String(withOther.json?.reason).slice(0, 120))
  check("  …and it does not accuse the caller of a misspelling",
    !String(withOther.json?.reason).includes("check the spelling"),
    String(withOther.json?.reason).slice(0, 120))
}

// Refused on modes that do not walk.
const wrongMode = await callAnalyze(DIR, { mode: "stats", file: pickedFile } as any)
check("`file` is REFUSED by name on a mode that does not walk", wrongMode.isError && wrongMode.text.includes("file does not apply"), wrongMode.text.slice(0, 120))

console.log(fail === 0 ? "\nSYS-010: PASS" : `\nSYS-010: ${fail} FAILURE(S)`)
process.exit(fail === 0 ? 0 : 1)
