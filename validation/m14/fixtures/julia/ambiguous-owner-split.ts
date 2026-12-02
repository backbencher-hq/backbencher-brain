/**
 * THE SECOND NUMBER: of the AMBIGUOUS `calls` rows, how many are a collision a RECEIVER/OWNER
 * channel could separate, and how many are the SAME name declared N times in ONE scope?
 *
 * THE DISTINCTION IS THE WHOLE VALUE. The two look identical in the gate's `amb(decl)` column and
 * mean opposite things:
 *
 *   MULTI-METHOD    one scope declares the name N times — julia's multiple dispatch. In julia that
 *                   is ONE binding with N methods, so a name model that keys (name, owner, kind)
 *                   answers it with NO receiver channel at all. This is a NAME-SHAPE defect:
 *                   the analyzer publishes N symbols where julia has one.
 *   CROSS-OWNER     the name is declared once in each of N scopes, so only knowing the receiver
 *                   type can pick one. This needs a real channel and must be PRICED, not built.
 *
 * Usage: npx tsx validation/m14/fixtures/julia/ambiguous-owner-split.ts <dump.txt> --json out.json
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { parseFile } from "../../../../src/ast/pool-worker"

const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests/repositories")
const REPO = process.env.BB_CENSUS_REPO ?? "DataFrames.jl"
const dumpPath = process.argv[2]!
if (!dumpPath || !existsSync(dumpPath)) {
  console.error("usage: ambiguous-owner-split.ts <dump.txt> [--json out]")
  process.exit(2)
}

async function build(): Promise<Map<string, { files: Set<string>; kinds: Set<string>; perFile: Map<string, number> }>> {
  const repoDir = join(CR, REPO)
  const tracked = execFileSync("git", ["-C", repoDir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter((s) => s.endsWith(".jl"))
  const map = new Map<string, { files: Set<string>; kinds: Set<string>; perFile: Map<string, number> }>()
  for (const rel of tracked) {
    try {
      const r: any = await parseFile(join(repoDir, rel), repoDir)
      for (const s of (r?.symbols ?? []) as any[]) {
        if (typeof s?.name !== "string" || !s.name) continue
        const e = map.get(s.name) ?? { files: new Set(), kinds: new Set(), perFile: new Map() }
        e.files.add(rel)
        e.kinds.add(String(s.kind))
        e.perFile.set(rel, (e.perFile.get(rel) ?? 0) + 1)
        map.set(s.name, e)
      }
    } catch { /* counted by the declared-set census; not this question */ }
  }
  return map
}

const main = async () => {
  const decl = await build()
  const rows = readFileSync(dumpPath, "utf8").split("\n").filter((l) => l.startsWith("DUMP\t"))
    .map((l) => l.split("\t")).filter((c) => c[1] === "calls" && c[2] !== "unresolved" && c[2] !== "bindingVerified")
  const cls = { multiMethodOneFile: 0, multiKindOneFile: 0, crossFileOnePerFile: 0, crossFileManyPerFile: 0, unknown: 0 }
  const topMulti: Map<string, number> = new Map()
  const topCross: Map<string, number> = new Map()
  for (const c of rows) {
    const tgt = c[3]!
    const leaf = tgt.includes(".") ? tgt.slice(tgt.lastIndexOf(".") + 1) : tgt
    const e = decl.get(tgt) ?? decl.get(leaf)
    if (!e) { cls.unknown++; continue }
    const files = e.files.size
    const maxPerFile = Math.max(...e.perFile.values())
    if (files === 1 && e.kinds.size === 1) { cls.multiMethodOneFile++; topMulti.set(tgt, (topMulti.get(tgt) ?? 0) + 1) }
    else if (files === 1) { cls.multiKindOneFile++; topMulti.set(tgt, (topMulti.get(tgt) ?? 0) + 1) }
    else if (maxPerFile === 1) { cls.crossFileOnePerFile++; topCross.set(tgt, (topCross.get(tgt) ?? 0) + 1) }
    else { cls.crossFileManyPerFile++; topCross.set(tgt, (topCross.get(tgt) ?? 0) + 1) }
  }
  const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([target, rows]) => ({ target, rows }))
  const out = {
    generatedFor: "julia lane — the ambiguous `calls` rows split by whether a receiver channel could separate them",
    repo: REPO, dump: dumpPath, rows: rows.length, classes: cls,
    rule: "MULTI-METHOD (one file, one kind) = julia multiple dispatch = ONE binding, N methods — a name-shape defect, fixable with no receiver channel. CROSS-FILE (name declared in >1 file, once each) = a genuine owner/receiver collision, which must be PRICED before built.",
    topMultiMethod: top(topMulti, 25), topCrossOwner: top(topCross, 25),
  }
  const j = process.argv.indexOf("--json")
  if (j > 0) writeFileSync(process.argv[j + 1]!, JSON.stringify(out, null, 2) + "\n")
  console.log(`ambiguous \`calls\` rows: ${rows.length}`)
  console.log(`  MULTI-METHOD   one file, one kind (dispatch; ONE binding)   ${String(cls.multiMethodOneFile).padStart(5)}`)
  console.log(`  MULTI-KIND     one file, >1 kind                           ${String(cls.multiKindOneFile).padStart(5)}`)
  console.log(`  CROSS-FILE     >1 file, one decl per file (owner needed)   ${String(cls.crossFileOnePerFile).padStart(5)}`)
  console.log(`  CROSS-FILE     >1 file, >1 decl per file                   ${String(cls.crossFileManyPerFile).padStart(5)}`)
  console.log(`  UNKNOWN        name not in declared set                    ${String(cls.unknown).padStart(5)}`)
  console.log(`\n  top MULTI-METHOD targets (dispatch, not collision):`)
  for (const { target, rows: n } of out.topMultiMethod.slice(0, 12)) console.log(`    ${String(n).padStart(4)}  ${target}`)
  console.log(`\n  top CROSS-OWNER targets (needs a receiver channel):`)
  for (const { target, rows: n } of out.topCrossOwner.slice(0, 12)) console.log(`    ${String(n).padStart(4)}  ${target}`)
}
main()
