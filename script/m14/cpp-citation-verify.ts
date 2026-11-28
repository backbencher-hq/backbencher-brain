/**
 * cpp-citation-verify — RED-CAPABLE control for the ISO C++ citation claim (`iso-cpp-stdlib`).
 *
 * Asserts, as things that can FAIL:
 *  1. the analyzer's copied vocabulary is IDENTICAL to `ISO_CPP_STDLIB` in script/m14/citations.ts
 *     (a drift between the committed list and the analyzer's copy is the exact defect the copy invites);
 *  2. BY DEFAULT (claim shipped), a LISTED symbol spelled `std::<symbol>` carries
 *     `metadata.languageNamespace = [<symbol>]` — and the target is the symbol (exact);
 *  3. NEGATIVES get NO claim: an unlisted `std::` symbol, a listed symbol reached through another root,
 *     and an unqualified call;
 *  4. the KILL-SWITCH (`BB_CPP_CITATION=0`) removes every claim and leaves the rows identical;
 *  5. population invariance: the flag changes no (type,target) row.
 *
 * The CLAIM's verification (extOK / verifiedBy namespace; unlisted root REFUTES) is the gate's job and is
 * measured by the arm, not here — this script controls the EMISSION only.
 *
 * USAGE: bun run script/m14/cpp-citation-verify.ts [--text]   EXIT 0 pass · 3 fail
 */
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..")
const FIX = path.join(ROOT, "validation", "m14", "fixtures", "cpp", "citation")
const TEXT = process.argv.includes("--text")

const cites: any = await import(path.join(ROOT, "script/m14/citations.ts"))
const committed: string[] = cites.ISO_CPP_STDLIB?.roots ?? []
const { getParser } = await import(path.join(ROOT, "script/m14/run-fixtures.ts"))
const cppMod: any = await import(path.join(ROOT, "src/ast/real-cpp-analyzer.ts"))
const parser: any = await getParser("cpp")
const analyzer: any = new cppMod.RealCppAnalyzer()
const src = fs.readFileSync(path.join(FIX, "citation.cpp"), "utf8")

const run = async (mode: "default" | "off") => {
  const prev = process.env.BB_CPP_CITATION
  // SHIPPED 2026-11-16: the claim is ON by default, so the DEFAULT arm is the shipped one and the
  // second arm is the documented kill-switch rather than the old opt-in.
  if (mode === "off") process.env.BB_CPP_CITATION = "0"
  else delete process.env.BB_CPP_CITATION
  const tree: any = parser.parse(src, path.join(FIX, "citation.cpp"))
  try {
    return await analyzer.analyze(tree.rootNode, src, "fixtures/cpp/citation/citation.cpp")
  } finally {
    tree.delete?.()
    if (prev === undefined) delete process.env.BB_CPP_CITATION
    else process.env.BB_CPP_CITATION = prev
  }
}
const off = await run("off")
const on = await run("default")
const rows = (r: any) => (r.relationships ?? []) as any[]
const calls = (r: any, target: string, qualifiedContains?: string) => rows(r).filter((x: any) => x.type === "calls" && x.target === target && (qualifiedContains === undefined || String(x.metadata?.qualified ?? "").includes(qualifiedContains)))
const claimsOf = (rs: any[]) => rs.filter((x: any) => Array.isArray(x.metadata?.languageNamespace))

const checks: Array<{ id: string; ok: boolean; detail: string }> = []
const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })

// 1. vocabulary copy drift guard
const analyzerRoots = (() => {
  // the analyzer does not export its set; parse it from the source's copied block (the copy is literal)
  const text = fs.readFileSync(path.join(ROOT, "src/ast/real-cpp-analyzer.ts"), "utf8")
  const start = text.indexOf("const CPP_CITATION_STDLIB_ROOTS")
  const end = text.indexOf("])", start)
  const blockText = start >= 0 && end > start ? text.slice(start, end) : ""
  const found = [...blockText.matchAll(/"([^"]+)"/g)].map((m) => m[1])
  return found
})()
check("vocabulary-copy-matches-committed", JSON.stringify(analyzerRoots.slice().sort()) === JSON.stringify(committed.slice().sort()), `analyzer=${analyzerRoots.length} committed=${committed.length}`)

// 1b. THE SECOND COPY — the ISO C library vocabulary, reused from the C lane's committed list. Same
// drift guard, because the same defect class: a copy that stops matching the committed list is a lane
// citing a name that is not in the vocabulary it claims, which the arbiter would REFUTE (extFAIL).
const committedIsoC: string[] = cites.ISO_C_STDLIB?.roots ?? []
const analyzerIsoC = (() => {
  const text = fs.readFileSync(path.join(ROOT, "src/ast/real-cpp-analyzer.ts"), "utf8")
  const start = text.indexOf("const CPP_CITATION_ISO_C_ROOTS")
  const end = text.indexOf("])", start)
  const blockText = start >= 0 && end > start ? text.slice(start, end) : ""
  return [...blockText.matchAll(/"([^"]+)"/g)].map((m) => m[1])
})()
check(
  "iso-c-vocabulary-copy-matches-committed",
  analyzerIsoC.length > 0 && JSON.stringify(analyzerIsoC.slice().sort()) === JSON.stringify(committedIsoC.slice().sort()),
  `analyzer=${analyzerIsoC.length} committed=${committedIsoC.length}`,
)

// 2. positives — exact target, listed symbol, root std
for (const [target, shape] of [["move", "std::move"], ["string", "std::string"], ["max", "std::max"]] as const) {
  const rs = claimsOf(calls(on, target, shape))
  check(`listed-${target}-claimed`, rs.length >= 1 && Array.isArray(rs[0].metadata.languageNamespace) && rs[0].metadata.languageNamespace[0] === target && rs[0].metadata.languageNamespace.length === 1, `rows=${rs.length}`)
}
// 3. negatives
check("unlisted-std-symbol-unclaimed", claimsOf(calls(on, "for_each")).length === 0, `claims=${claimsOf(calls(on, "for_each")).length}`)
check("listed-symbol-other-root-unclaimed", claimsOf(calls(on, "move", "mylib::")).length === 0, `claims=${claimsOf(calls(on, "move", "mylib::")).length}`)
check("unqualified-call-unclaimed", claimsOf(calls(on, "move").filter((x: any) => !String(x.metadata?.qualified ?? "").includes("::"))).length === 0, "bare move claimed")
// 3c. THE ISO C ARM (deep review F3): an UNQUALIFIED ISO C name IS claimed, exactly and only itself.
for (const target of ["memcpy", "strlen"] as const) {
  const rs = claimsOf(calls(on, target).filter((x: any) => !String(x.metadata?.qualified ?? "").includes("::")))
  check(
    `iso-c-unqualified-${target}-claimed`,
    rs.length >= 1 &&
      rs.every((x: any) => Array.isArray(x.metadata.languageNamespace) && x.metadata.languageNamespace.length === 1 && x.metadata.languageNamespace[0] === target) &&
      rs.every((x: any) => x.metadata.languageNamespacePolicy === "strict-absent"),
    `rows=${rs.length}`,
  )
}
// …and a QUALIFIED spelling of the same name is NOT: `mylib::free` names mylib's function.
{
  // NON-VACUOUS: the fixture must actually WRITE a qualified spelling of a listed ISO C name, or this
  // assertion would pass by having nothing to check — the vacuous-pass class this lane has retired twice.
  const qualifiedFree = calls(on, "free").filter((x: any) => String(x.metadata?.qualified ?? "").includes("::"))
  check(
    "iso-c-qualified-spelling-unclaimed",
    qualifiedFree.length >= 1 && claimsOf(qualifiedFree).length === 0,
    `rows=${qualifiedFree.length} claims=${claimsOf(qualifiedFree).length}`,
  )
}
// …and an unqualified name that is NOT in the vocabulary stays unclaimed.
check("iso-c-unlisted-unqualified-unclaimed", claimsOf(calls(on, "custom_helper")).length === 0, `claims=${claimsOf(calls(on, "custom_helper")).length}`)
// 3b. NARROWING CONTRACT (Lead §18.27): every claim MUST carry the companion policy marker
check("policy-marker-on-claims", claimsOf(rows(on)).length > 0 && claimsOf(rows(on)).every((x: any) => x.metadata?.languageNamespacePolicy === "strict-absent"), "claimed row without the strict-absent policy marker")
check("policy-marker-only-with-claim", rows(on).filter((x: any) => x.metadata?.languageNamespacePolicy !== undefined).every((x: any) => Array.isArray(x.metadata?.languageNamespace)), "policy marker on a row with no claim")
// 4. flag-off byte-identity (metadata-only emission; rows identical)
const key = (x: any) => `${x.type}\u0000${x.target}`
check("killswitch-off-no-citation", claimsOf(rows(off)).length === 0, `claims=${claimsOf(rows(off)).length}`)
check("population-invariant", rows(off).map(key).sort().join("|") === rows(on).map(key).sort().join("|"), "rows differ with the kill-switch")
check("row-count-unchanged", rows(off).length === rows(on).length, `${rows(off).length} vs ${rows(on).length}`)

// RED PROOF: a deliberately impossible expectation makes the instrument exit 3, proving the failure path
// is reachable (the same discipline as the other lane instruments' --wrong-spec modes).
if (process.argv.includes("--prove-red")) {
  check("prove-red-control-unlisted-claims", claimsOf(calls(on, "for_each")).length > 0, "deliberately false expectation (the instrument must FAIL here)")
}
const failures = checks.filter((c) => !c.ok)
const report = { schemaVersion: 1, instrument: "script/m14/cpp-citation-verify.ts", fixture: path.relative(ROOT, FIX), vocabulary: { id: cites.ISO_CPP_STDLIB?.id, roots: committed.length, analyzerCopy: analyzerRoots.length }, checks, ok: failures.length === 0 }
if (TEXT) {
  console.log(`cpp-citation-verify — ${checks.length} assertions`)
  for (const c of checks) console.log(`  ${c.ok ? "PASS" : "FAIL"}  ${c.id}${c.ok ? "" : ` — ${c.detail}`}`)
  console.log(failures.length === 0 ? "PASS — listed std symbols claim; unlisted/mis-rooted/unqualified do not" : `FAIL — ${failures.length} assertion(s) failed`)
} else console.log(JSON.stringify(report, null, 1))
if (failures.length > 0) process.exit(3)
