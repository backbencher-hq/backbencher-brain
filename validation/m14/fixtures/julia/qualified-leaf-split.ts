/**
 * THE DEFECT THIS MEASURES: an extension of a `Base`/`Core` binding is published with the QUALIFIED
 * spelling as its symbol NAME (`Base.length`, `Base.getindex`, ...). A bare call site `length(x)`
 * therefore names a binding the corpus DOES declare, but under a spelling the bare target never
 * equals — so the name model answers "no declaration" for a name it has.
 *
 * THIS SPLITS the declared-but-unresolved rows into:
 *   LEAF-ONLY    the name is declared ONLY under a qualified spelling (`Base.length`), never as a
 *                bare `length`. A bare call can only reach it if the binding's leaf is registered.
 *                ⇒ THE FIXABLE CLASS, and the fix is a NAME SHAPE, not a receiver channel.
 *   BARE-OK      a bare declaration of the same name exists somewhere in the project, so the gate's
 *                `unresolved` is a SCOPE question (the call is in another file and this run has no
 *                project index) rather than a name-shape one.
 *
 * Usage: npx tsx validation/m14/fixtures/julia/qualified-leaf-split.ts <dump.txt> --json out.json
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { parseFile } from "../../../../src/ast/pool-worker"

const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests/repositories")
const REPO = process.env.BB_CENSUS_REPO ?? "DataFrames.jl"
const dumpPath = process.argv[2]!
if (!dumpPath || !existsSync(dumpPath)) { console.error("usage: qualified-leaf-split.ts <dump.txt> [--json out]"); process.exit(2) }

const QUALIFIED_BASE = /^(Base|Core|Docs|Main)\./

async function build() {
  const repoDir = join(CR, REPO)
  const tracked = execFileSync("git", ["-C", repoDir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter((s) => s.endsWith(".jl"))
  const bare = new Map<string, number>()       // leaf spelled BARE as a symbol name
  const qualifiedLeaf = new Map<string, Set<string>>() // leaf -> qualified names it is declared under
  for (const rel of tracked) {
    try {
      const r: any = await parseFile(join(repoDir, rel), repoDir)
      for (const s of (r?.symbols ?? []) as any[]) {
        if (typeof s?.name !== "string" || !s.name) continue
        if (QUALIFIED_BASE.test(s.name)) {
          const leaf = s.name.slice(s.name.indexOf(".") + 1)
          if (leaf) {
            const set = qualifiedLeaf.get(leaf) ?? new Set<string>()
            set.add(s.name)
            qualifiedLeaf.set(leaf, set)
          }
        } else if (!s.name.includes(".")) {
          bare.set(s.name, (bare.get(s.name) ?? 0) + 1)
        }
      }
    } catch { /* not this question */ }
  }
  return { bare, qualifiedLeaf }
}

const main = async () => {
  const { bare, qualifiedLeaf } = await build()
  const rows = readFileSync(dumpPath, "utf8").split("\n").filter((l) => l.startsWith("DUMP\t"))
    .map((l) => l.split("\t")).filter((c) => c[1] === "calls" && c[2] === "unresolved")
  let leafOnly = 0, bareOk = 0, nowhere = 0
  let leafOnlyBaseExt = 0, leafOnlyOwner = 0
  const topOwner: Map<string, number> = new Map()
  const topLeafOnly: Map<string, number> = new Map()
  const topNowhere: Map<string, number> = new Map()
  for (const c of rows) {
    const tgt = c[3]!
    const leaf = tgt.includes(".") ? tgt.slice(tgt.lastIndexOf(".") + 1) : tgt
    if (bare.has(tgt)) { bareOk++; continue }
    if (qualifiedLeaf.has(tgt) || qualifiedLeaf.has(leaf)) {
      leafOnly++
      const quals = qualifiedLeaf.get(tgt) ?? qualifiedLeaf.get(leaf) ?? new Set<string>()
      // A `Base`/`Core` extension is reachable by a bare call site once the leaf is registered — the
      // binding IS `Base.length`, and `using Base` puts that leaf in scope. A TYPE-owned name
      // (`SubDataFrame.parent`) is a property/field that only a RECEIVER can name.
      const onlyBase = [...quals].every((q) => QUALIFIED_BASE.test(q))
      if (onlyBase) leafOnlyBaseExt++
      else { leafOnlyOwner++; topOwner.set(tgt, (topOwner.get(tgt) ?? 0) + 1) }
      topLeafOnly.set(tgt, (topLeafOnly.get(tgt) ?? 0) + 1)
      continue
    }
    nowhere++
    topNowhere.set(tgt, (topNowhere.get(tgt) ?? 0) + 1)
  }
  const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([target, rows]) => ({ target, rows }))
  const out = {
    generatedFor: "julia lane — the unresolved `calls` rows split by HOW the corpus declares the name",
    repo: REPO, dump: dumpPath, unresolvedRows: rows.length,
    split: {
      leafOnlyQualified: leafOnly,
      ofWhichBaseOrCoreExtension: leafOnlyBaseExt,
      ofWhichTypeOwnedNeedsReceiver: leafOnlyOwner,
      bareDeclaredElsewhere: bareOk,
      nowhereInCorpus: nowhere,
    },
    rule: "LEAF-ONLY: the name IS declared in this corpus, but only as `Base.<leaf>` — the analyzer publishes the QUALIFIED spelling as the symbol name, so a bare call site can never match it. THIS IS THE FIXABLE NAME-SHAPE CLASS. BARE-OK: a bare declaration exists, so the miss is scope/index, not name shape. NOWHERE: a Base/stdlib/other-project binding — the documented external floor.",
    topLeafOnly, topNowhere: top(topNowhere, 30), topLeafOnlyList: top(topLeafOnly, 30), topTypeOwned: top(topOwner, 20),
  }
  const j = process.argv.indexOf("--json")
  if (j > 0) writeFileSync(process.argv[j + 1]!, JSON.stringify(out, null, 2) + "\n")
  console.log(`unresolved \`calls\` rows: ${rows.length}  (DataFrames.jl)`)
  console.log(`  LEAF-ONLY       declared in corpus, but only as Base.<leaf>   ${String(leafOnly).padStart(5)}  ← FIXABLE NAME SHAPE`)
  console.log(`  BARE-OK         a bare declaration exists elsewhere          ${String(bareOk).padStart(5)}`)
  console.log(`  NOWHERE         no corpus file declares it at all            ${String(nowhere).padStart(5)}  ← EXTERNAL FLOOR`)
  console.log(``)
  console.log(`  of the LEAF-ONLY class:`)
  console.log(`    Base/Core extension (bare-visible via 'using Base')        ${String(leafOnlyBaseExt).padStart(5)}  ← FIXABLE, no receiver needed`)
  console.log(`    TYPE-owned name (a property/field: only a receiver names it) ${String(leafOnlyOwner).padStart(5)}  ← needs a receiver channel`)
  console.log(`\n  top LEAF-ONLY (a bare call can never reach these):`)
  for (const { target, rows: n } of out.topLeafOnlyList.slice(0, 20)) console.log(`    ${String(n).padStart(4)}  ${target}`)
  console.log(`\n  top TYPE-OWNED (needs a receiver, NOT a name-shape fix):`)
  for (const { target, rows: n } of out.topTypeOwned.slice(0, 12)) console.log(`    ${String(n).padStart(4)}  ${target}`)
}
main()
