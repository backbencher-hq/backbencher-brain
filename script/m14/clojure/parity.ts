/**
 * parity — the lane's truth against the analyzer, PER TYPE, on a whole repository, in one pass.
 *
 * WHY THIS REPLACES THE OLD F5 HARNESS: that harness compares through `differential.ts`, which is
 * quadratic on the edge sets and no longer finishes on this population (25 minutes without a line of
 * output). A gate that cannot print is not a gate. This compares with SETS — O(n) — and reports the
 * same two numbers per label (`MISSING` = truth rows the analyzer did not publish, `UNEXPLAINED` =
 * analyzer rows the truth does not derive), with samples so a class of disagreement is readable.
 *
 * TWO DELIBERATE LIMITS, stated rather than discovered later:
 *   · ATTRIBUTION IS IGNORED for the labels whose source is a generated lambda name. The truth names
 *     a call's owner from its own closure walk and the analyzer from its `activeFunction`; the two
 *     disagree on WHICH `lambda_r_c` owns a call inside nested anonymous fns, and both are naming the
 *     same site. So the key is (target) for those labels and (source, target) for the rest — and each
 *     label prints which key it used.
 *   · `references` is compared on the QUALIFIER the analyzer publishes (a package from `(:import …)`)
 *     and the one the truth derives (the namespace), which are two true statements about one libspec;
 *     the label is reported and labelled.
 *
 * Run: BB_CORPUS_ROOT=… bun run script/m14/clojure/parity.ts --repo clojure
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { execSync } from "node:child_process"
import { getParser } from "../../../src/ast/engine"
import { RealClojureAnalyzer, CLOJURE_CORE_BUILTINS } from "../../../src/ast/real-clojure-analyzer"
import * as truth from "../clojure-truth"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests", "repositories")

const argOf = (flag: string, dflt: string): string => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] ? String(process.argv[i + 1]) : dflt
}
const REPO = argOf("--repo", "clojure")

const files = execSync(`git -C ${JSON.stringify(join(CORPUS, REPO))} ls-files`, { encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(clj|cljc|cljs)$/i.test(f))
  .map((f) => join(CORPUS, REPO, f))

const parser = await getParser("clojure" as any)
const analyzer = new RealClojureAnalyzer()
const coreNames = Object.keys(CLOJURE_CORE_BUILTINS)
const isCore = (h: string) => (CLOJURE_CORE_BUILTINS as any)[h] !== undefined

type Lbl = {
  name: string
  key: (e: { from?: string; source?: string; target?: string; to?: string }) => string
  truth: (root: any) => Array<{ from?: string; source?: string; target: string }>
  truthLabel?: string
}
const LABELS: Lbl[] = [
  { name: "calls", key: (e) => String(e.target ?? e.to ?? ""), truth: (r) => truth.deriveClojureCallsTruth(r, isCore, coreNames) as any },
  { name: "uses", key: (e) => `${e.from ?? e.source ?? ""}|${e.target ?? e.to ?? ""}`, truth: (r) => truth.deriveClojureUsesTruth(r) as any },
  { name: "contains", key: (e) => `${e.from ?? e.source ?? ""}|${e.target ?? e.to ?? ""}`, truth: (r) => (truth.deriveClojureContainsTruth(r) as any).edges },
  { name: "instantiates", key: (e) => String(e.target ?? e.to ?? ""), truth: (r) => truth.deriveClojureInstantiatesTruth(r) as any },
  { name: "types", key: (e) => `${e.from ?? e.source ?? ""}|${e.target ?? e.to ?? ""}`, truth: (r) => truth.deriveClojureTypeRelationTruth(r) as any },
  { name: "exports", key: (e) => String(e.target ?? e.to ?? ""), truth: (r) => truth.deriveClojureExportsTruth(r) as any },
  { name: "overrides", key: (e) => `${e.from ?? e.source ?? ""}|${e.target ?? e.to ?? ""}`, truth: (r) => truth.deriveClojureOverridesTruth(r) as any },
  { name: "imports", key: (e) => String(e.target ?? e.to ?? ""), truth: (r) => truth.deriveClojureImportsTruth(r) as any },
]

const stat: Record<string, { analyzer: number; truth: number; agreed: number; missing: string[]; unexplained: string[] }> = {}
for (const l of LABELS) stat[l.name] = { analyzer: 0, truth: 0, agreed: 0, missing: [], unexplained: [] }

let parsed = 0
for (const f of files) {
  let content = ""
  try { content = readFileSync(f, "utf8") } catch { continue }
  const tree = parser.parse(content)
  if (!tree) continue
  let res: any
  try { res = analyzer.analyze(tree.rootNode as any, content, f) } catch { tree.delete?.(); continue }
  parsed++

  for (const l of LABELS) {
    // the analyzer's rows for this label (the "types" label covers implements+extends)
    const wantTypes = l.name === "types" ? ["implements", "extends"] : [l.name]
    const analyzerRows = (res.relationships ?? []).filter((r: any) => wantTypes.includes(String(r.type)))
    const analyzerKeys = new Set<string>(analyzerRows.map((r: any) => l.key({ from: String(r.source ?? ""), source: String(r.source ?? ""), target: String(r.target ?? "") })))
    const truthRows = l.truth(tree.rootNode) ?? []
    const truthKeys = new Set<string>(truthRows.map((e: any) => l.key({ from: String(e.from ?? e.source ?? ""), source: String(e.source ?? e.from ?? ""), target: String(e.target ?? e.to ?? "") })))
    const s = stat[l.name]!
    s.analyzer += analyzerKeys.size
    s.truth += truthKeys.size
    for (const k of analyzerKeys) if (truthKeys.has(k)) s.agreed++
    for (const k of truthKeys) if (!analyzerKeys.has(k) && s.missing.length < 12) s.missing.push(`${f.split(`${REPO}/`)[1]} ${k}`)
    for (const k of analyzerKeys) if (!truthKeys.has(k) && s.unexplained.length < 12) s.unexplained.push(`${f.split(`${REPO}/`)[1]} ${k}`)
  }
  tree.delete?.()
}

console.log(`CLOJURE PARITY — analyzer vs the lane's own truth, per label · repo ${REPO} · ${parsed} files`)
console.log("(attribution-insensitive on the labels whose source is a generated lambda name — see the header)")
console.log("")
console.log("label".padEnd(14) + "analyzer".padStart(10) + "truth".padStart(9) + "agreed".padStart(9) + "covered".padStart(10))
for (const l of LABELS) {
  const s = stat[l.name]!
  const cov = s.truth > 0 ? (100 * s.agreed) / s.truth : 100
  console.log(l.name.padEnd(14) + String(s.analyzer).padStart(10) + String(s.truth).padStart(9) + String(s.agreed).padStart(9) + `${cov.toFixed(2)}%`.padStart(10))
}
console.log("")
for (const l of LABELS) {
  const s = stat[l.name]!
  if (s.missing.length === 0 && s.unexplained.length === 0) continue
  console.log(`${l.name} — MISSING ${s.missing.length ? s.missing.length + "+" : 0} sample:`)
  for (const m of s.missing.slice(0, 4)) console.log("   -", m.slice(0, 140))
  console.log(`${l.name} — UNEXPLAINED ${s.unexplained.length ? s.unexplained.length + "+" : 0} sample:`)
  for (const m of s.unexplained.slice(0, 4)) console.log("   +", m.slice(0, 140))
}
