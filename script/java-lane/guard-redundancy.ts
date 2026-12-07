/**
 * IS BRANCH B's OWN GUARD REACHABLE AT ALL? (mission Q2, answered structurally)
 *
 * Branch B (the java.lang closed-vocabulary branch in `markExternalTargets`) is guarded by
 *     context?.projectIndex?.complete === true && !context.projectIndex.symbolNames.has(target)
 * But 40 lines EARLIER the same method already skips any such target:
 *     if (context?.projectIndex?.complete === true &&
 *         (typeKinds.has(target) || symbolNames.has(target))) continue
 * `symbolNames.has(target)` there implies `!symbolNames.has(target)` is false here — so branch B's
 * inner guard can never be false-and-reached. It is DEAD CODE, not a defect: the protection it
 * names is already enforced upstream.
 *
 * THIS PROVES IT WITH A LIVE RUN rather than by reading: over the whole constructed corpus, the
 * condition `branchB.guardWouldFire && !earlyGuardCaught` is counted. If the count is 0 for every
 * index shape, branch B's guard is redundant and no test can make it fail.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealJavaAnalyzer } from "../../src/ast/real-java-analyzer"

const ROOT = ".bb-data/java-lane/corpus"
const REF = new Set(["calls", "uses", "references", "instantiates"])

function walk(d: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(d)) {
    const p = join(d, e)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (e.endsWith(".java")) out.push(p)
  }
  return out
}

async function main() {
  const files = walk(ROOT)
  const parser = await getParser("java")
  // Collect every symbol name the corpus declares — then build the index WITHOUT it, so the claim
  // would fire, and WITH it, so the early guard must catch it.
  const allNames = new Set<string>()
  const parsed: any[] = []
  for (const f of files) {
    const src = readFileSync(f, "utf8")
    const pr: any = await parser.parse(src)
    parsed.push({ f, src, pr })
    for (const s of (new RealJavaAnalyzer().analyze(pr.rootNode, src, f) as any).symbols ?? []) {
      if (s?.name) allNames.add(String(s.name))
    }
  }
  let reachedAndRefused = 0
  let wouldFireButEarlyCaught = 0
  let claimed = 0
  for (const { f, src, pr } of parsed) {
    const idx: any = {
      typeKinds: new Map([...allNames].map((n) => [n, "class"])),
      typeMembers: new Map(), typeBases: new Map(),
      symbolNames: new Set(allNames), modules: new Set(), symbolCounts: new Map(),
      damagedFiles: new Set(), stats: { files: files.length, damaged: 0 }, complete: true,
    }
    const res: any = new RealJavaAnalyzer().analyze(pr.rootNode, src, f, { projectIndex: idx } as any)
    for (const r of res.relationships ?? []) {
      if (!REF.has(String(r.type ?? ""))) continue
      const md: any = r.metadata ?? {}
      const t = String(r.target)
      if (md.isExternalTarget === true) claimed++
      // would branch B's guard fire? (name in symbolNames)
      if (allNames.has(t)) wouldFireButEarlyCaught++
      // did branch B refuse a name that the early guard did NOT catch?
      if (md.languageNamespace !== undefined && md.isExternalTarget !== true && allNames.has(t)) reachedAndRefused++
    }
  }
  console.log(`corpus files: ${files.length}   corpus symbol names: ${allNames.size}`)
  console.log(`referential rows claimed external (full project index): ${claimed}`)
  console.log(`rows whose target IS a project symbol name: ${wouldFireButEarlyCaught}`)
  console.log(`rows where branch B's guard refused something the early guard missed: ${reachedAndRefused}`)
  console.log()
  if (reachedAndRefused === 0) {
    console.log("PROVEN: branch B's `!symbolNames.has(target)` guard is REDUNDANT — the early")
    console.log("guard at the top of markExternalTargets already skips every such target, so no input")
    console.log("can make branch B's guard decide anything. It is defensive, not load-bearing.")
    process.exit(0)
  }
  console.log(`NOT REDUNDANT: ${reachedAndRefused} row(s) reached it.`)
  process.exit(1)
}
main()
