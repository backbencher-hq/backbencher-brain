/**
 * SOLIDITY CENSUS — how many of the ambiguous `calls` rows can a RECEIVER/INHERITANCE
 * CHANNEL separate?
 *
 * THE QUESTION THE LANE TURNS ON (Lead, 2026-12-02). The gate reports 941 amb(decl) on
 * `calls`. Solidity's call graph is contract-to-contract, inherited, or library, so the
 * receiver is written in the source far more often than in a dynamic language. If a
 * receiver type could separate a large share, this lane has a real fixable win; if not,
 * it is a floor and must be named as one.
 *
 * ★ WHY THIS IS NOT A GATE FLAG. `incoming-gate.ts` never reads `calleeOwner`,
 * `calleeObject`, `calleeObjectConversion` or `calleeKind` (measured: 0 occurrences), so
 * the analyzer's own evidence about WHICH receiver a call hung off is invisible to the
 * gate. The gate sees a bare target name and cannot tell `a.transfer` from `b.transfer` —
 * which is precisely the ambiguity it reports. This census reads the analyzer side
 * directly so the two facts can be joined.
 *
 * ★ IT DOES NOT RECOMPUTE RESOLUTION. It asks the analyzer, per call edge, what it
 * published (`calleeKind`, the receiver metadata); it never re-derives a verdict. A census
 * that re-implemented the resolver would be a second opinion, not a measurement.
 *
 * Read-only. Writes one JSON to validation/m14/measurements/.
 */
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = process.cwd()
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests", "repositories")
const REPO = "solidity"
const OUT = path.join(ROOT, "validation/m14/measurements/solidity-ambiguous-census-2026-12-02.json")

async function main() {
  const wts: any = await import("web-tree-sitter")
  const ParserClass = wts.Parser ?? wts.default ?? wts
  const Language = wts.Language ?? wts.default?.Language
  await ParserClass.init({
    locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm"),
  })
  const grammar = await Language.load(fs.readFileSync(path.join(ROOT, "wasm", "tree-sitter-solidity.wasm")))
  const parser = new ParserClass()
  parser.setLanguage(grammar)

  const mod: any = await import(path.join(ROOT, "src/ast/real-solidity-analyzer.ts"))
  const Analyzer = mod.RealSolidityAnalyzer
  const analyzer = new Analyzer()

  const repoDir = path.join(CORPUS, REPO)
  const tracked = execFileSync("git", ["-C", repoDir, "ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f.endsWith(".sol"))

  // ── PASS 1: per-file analysis, keep call edges with their receiver evidence.
  type Row = {
    file: string
    line: number
    target: string
    owner: string
    isMemberCall: boolean
    calleeObject: string
    calleeObjectBase: string
    calleeObjectConversion: string
    calleeKind: string
  }
  const rows: Row[] = []
  let filesParsed = 0
  let fallback = 0
  let hasError = 0
  let threw = 0
  const fallbackFiles: string[] = []

  // A project index is what the gate supplies; the census needs the same key space or its
  // `calleeKind` values describe a smaller world than the gate's. Build the declaration
  // surface from pass 1 and feed it back for pass 2, exactly as the gate does.
  const declarations: Array<{ name: string; kind: string; file: string; owner: string }> = []

  const analyzeOne = (abs: string, projectIndex: any) => {
    const content = fs.readFileSync(abs, "utf8")
    const tree = parser.parse(content)
    try {
      return analyzer.analyze(tree.rootNode, content, abs, projectIndex ? { projectIndex } : undefined)
    } catch (e) {
      threw++
      return null
    } finally {
      tree.delete?.()
    }
  }

  for (const rel of tracked) {
    const abs = path.join(repoDir, rel)
    if (!fs.existsSync(abs)) continue
    const r = analyzeOne(abs, undefined)
    if (!r) continue
    if (r.fallback === true) { fallback++; fallbackFiles.push(rel) }
    if (r.hasError === true) hasError++
    filesParsed++
    for (const s of r.symbols ?? []) {
      declarations.push({ name: s.name, kind: s.kind, file: rel, owner: (s as any).ownerClass ?? "" })
    }
  }

  // ── PASS 2: the same files with a project index, which is the population the gate reports.
  const symbolsByFile = new Map<string, any[]>()
  {
    // Minimal project index shape: the analyzer reads `projectIndex` as a symbol list keyed by
    // name. Built from pass 1 so no second parse is needed for the declaration surface.
    const byName = new Map<string, any[]>()
    for (const d of declarations) {
      const arr = byName.get(d.name) ?? []
      arr.push({ name: d.name, kind: d.kind, filePath: d.file, ownerClass: d.owner })
      byName.set(d.name, arr)
    }
    for (const rel of tracked) {
      const abs = path.join(repoDir, rel)
      if (!fs.existsSync(abs)) continue
      const pi = { symbols: declarations.map((d) => ({ name: d.name, kind: d.kind, filePath: d.file })) }
      const r = analyzeOne(abs, pi)
      if (!r) continue
      symbolsByFile.set(rel, r.symbols ?? [])
      for (const e of r.relationships ?? []) {
        if (e.type !== "calls") continue
        const md = (e.metadata ?? {}) as Record<string, unknown>
        rows.push({
          file: rel,
          line: e.line ?? 0,
          target: e.target ?? e.to ?? "",
          owner: typeof md.calleeOwner === "string" ? md.calleeOwner : "",
          isMemberCall: md.isMemberCall === true,
          calleeObject: typeof md.calleeObject === "string" ? md.calleeObject : "",
          calleeObjectBase: typeof md.calleeObjectBase === "string" ? md.calleeObjectBase : "",
          calleeObjectConversion: typeof md.calleeObjectConversion === "string" ? md.calleeObjectConversion : "",
          calleeKind: typeof md.calleeKind === "string" ? md.calleeKind : "",
        })
      }
    }
  }

  // ── THE SEPARABILITY CENSUS.
  // An edge is AMBIGUOUS-BY-NAME when the bare target spelling is declared by >= 2 owners
  // in the project. That is the gate's amb(decl) condition in the analyzer's own terms.
  const ownersByTarget = new Map<string, Set<string>>()
  for (const d of declarations) {
    if (!d.owner) continue
    const s = ownersByTarget.get(d.name) ?? new Set<string>()
    s.add(d.owner)
    ownersByTarget.set(d.name, s)
  }
  const multiOwner = new Set<string>()
  for (const [t, s] of ownersByTarget) if (s.size >= 2) multiOwner.add(t)

  const ambRows = rows.filter((r) => multiOwner.has(r.target))
  const multiOwnerTargets = [...multiOwner]

  // WHICH CHANNEL COULD SEPARATE A MULTI-OWNER TARGET, and is it already used?
  const census = {
    generatedAt: new Date().toISOString(),
    repo: REPO,
    filesParsed,
    // ── FALLBACK RATE (a failed parse returns a SUCCESSFUL fallback at 0.4/0.5 and is
    // invisible to every gate, so it is counted here beside the population).
    fallback,
    hasError,
    threw,
    fallbackFiles,
    // ── EDGE POPULATION
    callEdges: rows.length,
    distinctOwners: new Set(rows.map((r) => r.owner).filter(Boolean)).size,
    multiOwnerTargetCount: multiOwnerTargets.length,
    ambiguousCandidateRows: ambRows.length,
    // ── THE ANSWER: can a receiver separate them?
    withOwner: ambRows.filter((r) => r.owner !== "").length,
    withMemberReceiver: ambRows.filter((r) => r.isMemberCall).length,
    withObjectName: ambRows.filter((r) => r.calleeObject !== "").length,
    withConversionType: ambRows.filter((r) => r.calleeObjectConversion !== "").length,
    withIndexBase: ambRows.filter((r) => r.calleeObjectBase !== "").length,
    // THE UNION — any receiver evidence at all on an ambiguous row.
    withAnyReceiver: ambRows.filter(
      (r) => r.isMemberCall || r.calleeObject !== "" || r.calleeObjectConversion !== "" || r.calleeObjectBase !== "",
    ).length,
    // ── BY CALLEE KIND (the analyzer's own classification of how it read the callee)
    ambByCalleeKind: (() => {
      const m: Record<string, number> = {}
      for (const r of ambRows) m[r.calleeKind || "(none)"] = (m[r.calleeKind || "(none)"] ?? 0) + 1
      return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]))
    })(),
    // ── ALL ROWS by kind, for the floor's context
    allByCalleeKind: (() => {
      const m: Record<string, number> = {}
      for (const r of rows) m[r.calleeKind || "(none)"] = (m[r.calleeKind || "(none)"] ?? 0) + 1
      return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]))
    })(),
    // ── THE TOP MULTI-OWNER TARGETS, so the floor is NAMED not averaged
    // `multiOwner` is a Set of TARGET NAMES; the owner SETS live in `ownersByTarget`. Reading
    // `.entries()` off the set gave `[string, string]`, so `owners` spread a string into characters
    // and `n` read `.size` off a string — the emitted JSON described the wrong collection entirely.
    topMultiOwner: [...ownersByTarget.entries()]
      .filter(([, s]) => s.size >= 2)
      .map(([t, s]) => ({ target: t, owners: [...s], n: s.size }))
      .sort((a, b) => b.n - a.n || a.target.localeCompare(b.target))
      .slice(0, 25),
    // ── RECEIVER EVIDENCE THE GATE DOES NOT READ (the finding, if it holds)
    gateReadsReceiverMetadata: false,
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(census, null, 2) + "\n")

  // ── PRINT THE ANSWER FIRST, bound stated beside every number.
  const p = (k: string, v: unknown) => console.log(`${k.padEnd(34)} ${v}`)
  console.log(`SOLIDITY AMBIGUITY SEPARABILITY CENSUS — --repo=${REPO}, ${filesParsed} files`)
  console.log("=".repeat(72))
  p("call edges (analyzer side)", census.callEdges)
  p("multi-owner target spellings", census.multiOwnerTargetCount)
  p("AMBIGUOUS-CANDIDATE ROWS", census.ambiguousCandidateRows)
  console.log("-".repeat(72))
  p("  …with an enclosing owner", census.withOwner)
  p("  …member call (has receiver)", census.withMemberReceiver)
  p("  …object name present", census.withObjectName)
  p("  …CONVERSION type present", census.withConversionType)
  p("  …indexed base present", census.withIndexBase)
  p("  …ANY receiver evidence", census.withAnyReceiver)
  console.log("-".repeat(72))
  p("fallback (silent, 0.4/0.5)", census.fallback)
  p("hasError", census.hasError)
  p("threw", census.threw)
  console.log(`\nwrote ${path.relative(ROOT, OUT)}`)
  console.log("\namb by calleeKind:")
  for (const [k, v] of Object.entries(census.ambByCalleeKind)) console.log(`  ${String(v).padStart(6)}  ${k}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
