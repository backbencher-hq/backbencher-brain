// CLOJURE LANE — RESOLUTION CENSUS (review instrument). Read-only.
//
// WHAT IT ANSWERS, in one pass per file and two passes per project:
//   pass 1 — every published symbol's `name` and `qualifiedName` per project (the key space
//            production resolves in: qualifiedName exact, or a bare name whose count is 1);
//   pass 2 — every edge classified resolved / ambiguous / unresolved, and EVERY REMAINING ROW
//            bucketed by the SHAPE of its target (interop static, namespace-qualified call,
//            dotted class, bare name, synthetic, member read, …), with samples.
//
// A residual count says how much is left. This says WHAT is left, which is the only form of the
// number a fix can be chosen from.
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync } from "node:fs"
import { execSync } from "node:child_process"
import * as path from "node:path"
import { getParser } from "../../../src/ast/engine"
import { RealClojureAnalyzer } from "../../../src/ast/real-clojure-analyzer"

const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPOS = (process.env.BB_REPOS ?? "clj-kondo,clojure,core.async").split(",")
const EXTS = [".clj", ".cljc", ".cljs", ".edn"]
const CAP = 1024 * 1024
const OUT = process.argv.find((a) => a.startsWith("--out="))?.slice("--out=".length)

function files(repo: string): string[] {
  const dir = path.join(CORPUS, repo)
  if (!existsSync(dir)) return []
  let tracked: string[] = []
  try {
    tracked = execSync(`git -C ${JSON.stringify(dir)} ls-files`, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n")
  } catch {
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) walk(p)
        else tracked.push(path.relative(dir, p))
      }
    }
    walk(dir)
  }
  return tracked
    .filter((f) => f.length > 0 && EXTS.some((e) => f.endsWith(e)))
    .map((f) => path.join(dir, f))
}

const cap = (s: string, n = 46) => (s.length > n ? s.slice(0, n) + "…" : s)

/** The shape of a target that did not resolve. Ordered: the first test that fires wins. */
function shapeOf(t: string, type: string): string {
  if (t.length === 0) return "empty"
  if (t.includes("\u0000")) return "binding-separator"
  if (/^lambda_-?\d+_-?\d+$/.test(t)) return "synthetic-lambda"
  const slash = t.indexOf("/")
  if (t.startsWith(".")) return "member-read-dot"
  if (slash > 0) {
    const head = t.slice(0, slash)
    const tail = t.slice(slash + 1)
    const c0 = head.charCodeAt(0)
    const upper = c0 >= 65 && c0 <= 90
    // `h2x//` — a qualified call whose own name is `/`
    if (tail.length === 0) return "qualified-trailing-slash"
    if (upper && !head.includes(".")) return "interop-static-bare-class"
    if (upper) return "interop-static-qualified-class"
    if (head.startsWith(".")) return "member-read-dot"
    return "qualified-namespace-call"
  }
  if (t.includes(".")) {
    const last = t.slice(t.lastIndexOf(".") + 1)
    const c0 = last.charCodeAt(0)
    if (c0 >= 65 && c0 <= 90) return "dotted-class"
    return "dotted-lowercase"
  }
  // a bare name: capitalised leaf = a class written bare; else a bare var name
  const c0 = t.charCodeAt(0)
  if (c0 >= 65 && c0 <= 90) return `bare-upper${type === "instantiates" ? "-ctor" : ""}`
  if (/^[A-Za-z_*+!?<>=&%$'-][A-Za-z0-9_*+!?<>=&%$'-]*$/.test(t)) return `bare-var`
  return "other"
}

const parser = await getParser("clojure" as any)
const analyzer = new RealClojureAnalyzer()

type Row = { file: string; rel: string; type: string; source: string; target: string; line: number }
const perRepo: Record<string, { files: number; rows: Row[] }> = {}

for (const repo of REPOS) {
  const fs = files(repo)
  const rows: Row[] = []
  for (const f of fs) {
    let size = 0
    try { size = statSync(f).size } catch { continue }
    if (size > CAP) continue
    let content: string
    try { content = readFileSync(f, "utf8") } catch { continue }
    const tree = parser.parse(content)
    if (!tree) continue
    let res: any
    try { res = analyzer.analyze(tree.rootNode as any, content, f) } catch { tree.delete?.(); continue }
    for (const r of res.relationships) {
      rows.push({ file: f, rel: f.slice(CORPUS.length + 1), type: r.type, source: String(r.source ?? ""), target: String(r.target ?? ""), line: r.line_number ?? 0 })
    }
    // the key space is accumulated separately (symbols are rows too)
    ;(rows as any).symbols = ((rows as any).symbols ?? []).concat(res.symbols.map((s: any) => ({ name: s.name, q: s.qualifiedName ?? "" })))
    tree.delete?.()
  }
  perRepo[repo] = { files: fs.length, rows }
  console.log(`${repo}: ${fs.length} files, ${rows.length} edges, ${((rows as any).symbols ?? []).length} symbols`)
}

// ── classification ───────────────────────────────────────────────────────
const byType: Record<string, { resolved: number; amb: number; unres: number; shapes: Record<string, number> }> = {}
const shapeSamples: Record<string, string[]> = {}
const shapeTotals: Record<string, number> = {}
const ambSamples: Record<string, string[]> = {}

for (const repo of REPOS) {
  const { rows } = perRepo[repo]!
  const syms: Array<{ name: string; q: string }> = (rows as any).symbols ?? []
  const nameCount = new Map<string, number>()
  const qual = new Set<string>()
  for (const s of syms) {
    if (s.name) nameCount.set(s.name, (nameCount.get(s.name) ?? 0) + 1)
    if (s.q) qual.add(s.q)
  }
  for (const r of rows) {
    const t = r.target
    const bt = (byType[r.type] ??= { resolved: 0, amb: 0, unres: 0, shapes: {} })
    if (qual.has(t) || (nameCount.get(t) ?? 0) === 1) { bt.resolved++; continue }
    if ((nameCount.get(t) ?? 0) > 1) {
      bt.amb++
      const k = `${r.type}.amb.${shapeOf(t, r.type)}`
      ;(ambSamples[k] ??= []).length < 4 && ambSamples[k]!.push(`${r.rel}:${r.line} ${t}`)
      continue
    }
    bt.unres++
    const sh = shapeOf(t, r.type)
    bt.shapes[sh] = (bt.shapes[sh] ?? 0) + 1
    const k = `${r.type}.${sh}`
    shapeTotals[k] = (shapeTotals[k] ?? 0) + 1
    const arr = (shapeSamples[k] ??= [])
    if (arr.length < 8) arr.push(`${r.rel}:${r.line} ${cap(r.source, 24)} -> ${cap(t)}`)
  }
}

console.log("\n=== PER TYPE ===")
for (const [t, v] of Object.entries(byType).sort((a, b) => (b[1].amb + b[1].unres) - (a[1].amb + a[1].unres))) {
  console.log(`${t}: resolved=${v.resolved} amb=${v.amb} unres=${v.unres}`)
  for (const [s, n] of Object.entries(v.shapes).sort((a, b) => b[1] - a[1])) console.log(`    ${String(n).padStart(6)} ${s}`)
  for (const [k, a] of Object.entries(ambSamples)) if (k.startsWith(t + ".amb.") && a.length) console.log(`    amb ${k.slice(t.length + 5)}: ${a[0]}`)
}

console.log("\n=== SHAPE TOTALS (sorted) ===")
for (const [k, n] of Object.entries(shapeTotals).sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(7)}  ${k}`)

console.log("\n=== SAMPLES PER SHAPE ===")
for (const [k, a] of Object.entries(shapeSamples)) {
  console.log(`\n[${k}]  (${shapeTotals[k]})`)
  for (const s of a) console.log("   " + s)
}

if (OUT) writeFileSync(OUT, JSON.stringify({ byType, shapeTotals, shapeSamples }, null, 2))
