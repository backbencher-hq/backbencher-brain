/**
 * THE CENSUS THAT DECIDES THIS LANE: of the `calls` rows the name model could not resolve, how
 * many name something the CORPUS ITSELF DECLARES?
 *
 * A `calls` row is unresolved when `targetSymbolId` is null. In julia that can mean two very
 * different things, and the difference is the whole question:
 *
 *   DECLARED   the target names a binding some file in the corpus declares, so the name model had
 *              an answer available and failed to reach it. This is a FIXABLE DEFECT CLASS.
 *   EXTERNAL   the target names a `Base`/stdlib/package binding no file of the corpus declares
 *              (Julia's `Base` is not vendored here). This is a documented FLOOR.
 *
 * NEITHER SIDE IS ASSUMED. The declared set is built by walking the population with the SAME
 * analyzer production uses, so "declared" is a measured fact about this corpus and not a guess
 * about Julia's namespaces.
 *
 * Usage: npx tsx validation/m14/fixtures/julia/unresolved-calls-census.ts <dump.txt> [--json out]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { parseFile } from "../../../../src/ast/pool-worker"

const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests/repositories")
const REPO = process.env.BB_CENSUS_REPO ?? "DataFrames.jl"
const dumpPath = process.argv[2]
if (!dumpPath || !existsSync(dumpPath)) {
  console.error("usage: unresolved-calls-census.ts <dump.txt> [--json out]")
  process.exit(2)
}

/** Julia's `Base`/stdlib bindings this lane must NOT count as a corpus declaration merely because
 *  a corpus file happens to define a same-named method. Kept explicit and small: the test is
 *  "does a corpus FILE declare it", asked by walking those files, never by consulting this list. */
const dumpLines = readFileSync(dumpPath, "utf8").split("\n").filter((l) => l.startsWith("DUMP\t"))

interface Row { label: string; outcome: string; target: string; site: string; claim: string }
const rows: Row[] = []
for (const l of dumpLines) {
  const c = l.split("\t")
  // DUMP \t label \t outcome \t target \t site \t claim \t claimSpec \t bindReason \t reasonCode
  if (c.length < 5) continue
  if (c[1] !== "calls") continue
  rows.push({ label: c[1], outcome: c[2], target: c[3], site: c[4], claim: c[5] })
}

/** THE SHAPE OF A CALL SITE, because the shape names the mechanism that failed:
 *  qualified `Base.f`, broadcast `f.(x)`, bang-suffixed `push!`, operator-as-function `+(...)`,
 *  parametric `T{...}`, bare `f(x)`. */
function shape(t: string): string {
  if (/^[^A-Za-z0-9_]/.test(t) || /^[^\w.]*$/.test(t)) return "operator"
  if (t.startsWith("Base.") || t.startsWith("Core.")) return "qualified-base"
  if (t.includes(".")) return "qualified-other"
  if (t.endsWith("!")) return "bang"
  if (t.includes("{") || t.includes("}")) return "parametric"
  return "bare"
}

// ── THE DECLARED SET: walk the population with the production analyzer. ─────────────────────────
async function declaredNames(): Promise<{ names: Set<string>; files: number; threw: number; fellBack: number }> {
  const repoDir = join(CR, REPO)
  const tracked: string[] = execFileSync("git", ["-C", repoDir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter((s) => s.endsWith(".jl"))
  const names = new Set<string>()
  let fellBack = 0
  let threw = 0
  let files = 0
  for (const rel of tracked) {
    try {
      const r = await parseFile(join(repoDir, rel), repoDir)
      if ((r as any)?.fallback) fellBack++
      for (const s of (r?.symbols ?? []) as any[]) {
        if (typeof s?.name === "string" && s.name.length > 0) {
          names.add(s.name)
          // a qualified name's leaf is a declared binding under its owner as well
          if (typeof s.qualifiedName === "string" && s.qualifiedName.includes(".")) {
            names.add(s.qualifiedName.slice(s.qualifiedName.lastIndexOf(".") + 1))
          }
        }
      }
      files++
    } catch {
      threw++
    }
  }
  return { names, files, threw, fellBack }
}

const main = async () => {
  const { names, files, threw, fellBack } = await declaredNames()
  const byOutcome = new Map<string, { total: number; declared: number; external: number }>()
  const unresShape = new Map<string, { total: number; declared: number; external: number }>()
  const byShape = new Map<string, { total: number; declared: number; external: number }>()
  const declaredTgt = new Map<string, number>()
  const externalTgt = new Map<string, number>()
  let declared = 0
  let external = 0
  for (const r of rows) {
    const leaf = r.target.includes(".") ? r.target.slice(r.target.lastIndexOf(".") + 1) : r.target
    const isDeclared = names.has(r.target) || names.has(leaf)
    const ob = byOutcome.get(r.outcome) ?? { total: 0, declared: 0, external: 0 }
    ob.total++
    if (isDeclared) ob.declared++
    else ob.external++
    byOutcome.set(r.outcome, ob)
    const s = shape(r.target)
    if (r.outcome === "unresolved") {
      const us = unresShape.get(s) ?? { total: 0, declared: 0, external: 0 }
      us.total++
      if (isDeclared) us.declared++
      else us.external++
      unresShape.set(s, us)
    }
    const b = byShape.get(s) ?? { total: 0, declared: 0, external: 0 }
    b.total++
    if (isDeclared) { b.declared++; declared++; declaredTgt.set(r.target, (declaredTgt.get(r.target) ?? 0) + 1) }
    else { b.external++; external++; externalTgt.set(r.target, (externalTgt.get(r.target) ?? 0) + 1) }
    byShape.set(s, b)
  }
  const top = (m: Map<string, number>, n: number) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n)

  const out = {
    generatedFor: "julia lane — of the non-resolved `calls` rows, how many name a CORPUS-DECLARED binding",
    repo: REPO,
    corpusRoot: CR,
    dump: dumpPath,
    population: { filesParsedForDeclaredSet: files, threw, fellBack, declaredNames: names.size },
    rows: rows.length,
    split: {
      declared: declared,
      external: external,
      declaredPct: rows.length ? Number(((declared / rows.length) * 100).toFixed(2)) : 0,
    },
    byOutcome: Object.fromEntries([...byOutcome.entries()].sort((a, b) => b[1].total - a[1].total)),
    byShape: Object.fromEntries([...byShape.entries()].sort((a, b) => b[1].total - a[1].total)),
    byShapeUnresolvedOnly: Object.fromEntries([...unresShape.entries()].sort((a, b) => b[1].total - a[1].total)),
    topDeclaredTargets: top(declaredTgt, 40).map(([target, n]) => ({ target, rows: n })),
    topExternalTargets: top(externalTgt, 40).map(([target, n]) => ({ target, rows: n })),
  }
  const jsonAt = process.argv.indexOf("--json")
  if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1]!, JSON.stringify(out, null, 2) + "\n")

  console.log(`census — ${rows.length} non-resolved \`calls\` rows over ${REPO}`)
  console.log(`declared set: ${names.size} names from ${files} file(s), ${threw} threw, ${fellBack} fell back`)
  console.log(``)
  console.log(`  DECLARED (fixable)   ${String(declared).padStart(6)}  ${out.split.declaredPct}%`)
  console.log(`  EXTERNAL (floor)     ${String(external).padStart(6)}  ${(100 - out.split.declaredPct).toFixed(2)}%`)
  console.log(``)
  console.log(`  ${"outcome".padEnd(18)}${"rows".padStart(8)}${"declared".padStart(10)}${"external".padStart(10)}`)
  for (const [o, v] of Object.entries(out.byOutcome)) {
    console.log(`  ${o.padEnd(18)}${String(v.total).padStart(8)}${String(v.declared).padStart(10)}${String(v.external).padStart(10)}`)
  }
  console.log(``)
  console.log(`  ${"shape".padEnd(18)}${"rows".padStart(8)}${"declared".padStart(10)}${"external".padStart(10)}`)
  for (const [s, v] of Object.entries(out.byShape)) {
    console.log(`  ${s.padEnd(18)}${String(v.total).padStart(8)}${String(v.declared).padStart(10)}${String(v.external).padStart(10)}`)
  }
  console.log(``)
  console.log(`  UNRESOLVED-ONLY, by shape (the fixable class, no ambiguous rows mixed in):`)
  console.log(`  ${"shape".padEnd(18)}${"rows".padStart(8)}${"declared".padStart(10)}${"external".padStart(10)}`)
  for (const [s, v] of Object.entries(out.byShapeUnresolvedOnly)) {
    console.log(`  ${s.padEnd(18)}${String(v.total).padStart(8)}${String(v.declared).padStart(10)}${String(v.external).padStart(10)}`)
  }
  console.log(``)
  console.log(`  top DECLARED targets (name model failed to reach a corpus declaration):`)
  for (const { target, rows: n } of out.topDeclaredTargets.slice(0, 15)) console.log(`    ${String(n).padStart(5)}  ${target}`)
  console.log(``)
  console.log(`  top EXTERNAL targets (no corpus file declares them):`)
  for (const { target, rows: n } of out.topExternalTargets.slice(0, 15)) console.log(`    ${String(n).padStart(5)}  ${target}`)
}
main()
