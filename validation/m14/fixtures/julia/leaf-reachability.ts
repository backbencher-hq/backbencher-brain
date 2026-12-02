/**
 * THE ACHIEVABLE WIN, MEASURED BEFORE THE FIX IS WRITTEN.
 *
 * Registering a bare leaf only RESOLVES a call site when the leaf has exactly ONE declaration in the
 * project. When N files extend `Base.<leaf>`, the bare leaf has N declarations and the row becomes
 * AMBIGUOUS instead — which is a different, smaller win, and conflating the two would let a fix be
 * credited with edges it did not resolve.
 *
 * Julia's own model is that `Base.length` declared in N files is ONE binding with N methods. This
 * instrument measures BOTH numbers so the fix's ceiling is known before it is built:
 *   RESOLVES     the leaf has exactly 1 declaration -> the bare key answers it
 *   AMBIGUOUS    the leaf has N>1 declarations     -> moves unresolved -> amb, not -> resolved
 *   NO-DECL      no leaf declaration at all (the external floor)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { parseFile } from "../../../../src/ast/pool-worker"

const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests/repositories")
const REPO = process.env.BB_CENSUS_REPO ?? "DataFrames.jl"
const dumpPath = process.argv[2]!
if (!dumpPath || !existsSync(dumpPath)) { console.error("usage: leaf-reachability.ts <dump.txt> [--json out]"); process.exit(2) }
const QUALIFIED_BASE = /^(Base|Core|Docs|Main)\./

const main = async () => {
  const repoDir = join(CR, REPO)
  const tracked = execFileSync("git", ["-C", repoDir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter((s) => s.endsWith(".jl"))
  const leafFiles = new Map<string, Set<string>>()   // leaf -> files declaring Base.<leaf>
  const leafCount = new Map<string, number>()        // leaf -> number of DECLARATIONS
  for (const rel of tracked) {
    try {
      const r: any = await parseFile(join(repoDir, rel), repoDir)
      for (const s of (r?.symbols ?? []) as any[]) {
        const n = String(s?.name ?? "")
        if (!QUALIFIED_BASE.test(n)) continue
        const leaf = n.slice(n.indexOf(".") + 1)
        if (!leaf) continue
        const set = leafFiles.get(leaf) ?? new Set<string>()
        set.add(rel)
        leafFiles.set(leaf, set)
        leafCount.set(leaf, (leafCount.get(leaf) ?? 0) + 1)
      }
    } catch { /* not this question */ }
  }
  const rows = readFileSync(dumpPath, "utf8").split("\n").filter((l) => l.startsWith("DUMP\t"))
    .map((l) => l.split("\t")).filter((c) => c[1] === "calls" && c[2] === "unresolved")
  const cls = { resolves: 0, becomesAmbiguous: 0, noLeafDecl: 0 }
  const topRes: Map<string, number> = new Map()
  const topAmb: Map<string, number> = new Map()
  for (const c of rows) {
    const tgt = c[3]!
    const leaf = tgt.includes(".") ? tgt.slice(tgt.lastIndexOf(".") + 1) : tgt
    const n = leafCount.get(leaf) ?? 0
    if (n === 0) { cls.noLeafDecl++; continue }
    if (n === 1) { cls.resolves++; topRes.set(tgt, (topRes.get(tgt) ?? 0) + 1) }
    else { cls.becomesAmbiguous++; topAmb.set(tgt, (topAmb.get(tgt) ?? 0) + 1) }
  }
  const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([target, rows]) => ({ target, rows }))
  const out = {
    generatedFor: "julia lane — the ACHIEVABLE ceiling of the bare-leaf fix, measured before it is written",
    repo: REPO, dump: dumpPath, unresolvedRows: rows.length,
    ceiling: cls,
    rule: "RESOLVES = the leaf has exactly ONE declaration in the project, so a bare key answers the call site. BECOMES-AMBIGUOUS = N>1 declarations of Base.<leaf> (julia's one-binding-N-methods), which moves the row out of unresolved but not into resolved. NO-LEAF-DECL = the external floor.",
    topResolves: top(topRes, 25), topBecomesAmbiguous: top(topAmb, 25),
  }
  const j = process.argv.indexOf("--json")
  if (j > 0) writeFileSync(process.argv[j + 1]!, JSON.stringify(out, null, 2) + "\n")
  console.log(`unresolved calls rows: ${rows.length}  (${REPO})`)
  console.log(`  RESOLVES            leaf has exactly 1 declaration   ${String(cls.resolves).padStart(5)}`)
  console.log(`  BECOMES-AMBIGUOUS   leaf has N>1 declarations        ${String(cls.becomesAmbiguous).padStart(5)}`)
  console.log(`  NO-LEAF-DECL        no leaf declaration (floor)      ${String(cls.noLeafDecl).padStart(5)}`)
  console.log(`\n  top RESOLVES:`)
  for (const { target, rows: n } of out.topResolves.slice(0, 15)) console.log(`    ${String(n).padStart(4)}  ${target}`)
  console.log(`\n  top BECOMES-AMBIGUOUS:`)
  for (const { target, rows: n } of out.topBecomesAmbiguous.slice(0, 12)) console.log(`    ${String(n).padStart(4)}  ${target}`)
}
main()
