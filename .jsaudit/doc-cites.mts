// EVERY CITATION IN docs/analyzers/javascript.md MUST RESOLVE — exact path, tree basename, or a
// path inside the measurement corpus. A citation that names nothing is a claim with no referent.
// NEGATIVE CONTROL: a planted bogus path MUST be reported missing, else this instrument is dead.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"

const DOC = "docs/analyzers/javascript.md"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const src = readFileSync(DOC, "utf8")
// backticked tokens that look like paths: contain a / or a known source extension
const toks = [...src.matchAll(/`([^`\n]{2,160})`/g)].map((m) => m[1]!.trim())
const isPathy = (t: string): boolean =>
  /^[\w.@/-]+$/.test(t) && (t.includes("/") || /\.(ts|mts|js|mjs|cjs|jsx|json|md|sh|wasm|css|scss|html|py|rb|go|java|kt|swift|dart|php|rs|c|cpp|h|zig|ex|exs|fs|scala|groovy|pl|elixir|vue|svelte|toml|yml|yaml|txt|log)$/.test(t))

// tree basenames, built once
const treeBase = new Map<string, string[]>()
const walk = (d: string): void => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.isFile()) (treeBase.get(e.name) ?? (treeBase.set(e.name, []), treeBase.get(e.name)!)).push(p)
  }
}
walk(process.cwd())
// corpus paths, keyed by the path as cited (repo-relative is how the doc writes them)
const corpusHit = (t: string): boolean => {
  const segs = t.split("/").filter(Boolean)
  if (segs.length === 0) return false
  // try every repo as a prefix root, bounded to a stat of the cited subpath
  let repos: string[] = []
  try { repos = readdirSync(CR).filter((r) => { try { return statSync(path.join(CR, r)).isDirectory() } catch { return false } }) } catch { return false }
  // the doc writes either `svelte/packages/...` or `packages/svelte/...`; try both spellings
  for (const r of repos) {
    if (segs[0] === r && segs.length > 1) {
      if (existsSync(path.join(CR, r, ...segs.slice(1)))) return true
    }
    if (existsSync(path.join(CR, r, ...segs))) return true
  }
  return false
}

function resolves(t: string): string | null {
  if (existsSync(t)) return "exact"
  const base = path.basename(t)
  const hits = treeBase.get(base) ?? []
  // a basename resolves when the tree carries it AND (no dir given, or some hit ends with the cited path)
  if (hits.length > 0) {
    if (!t.includes("/")) return `tree-basename(${hits.length})`
    if (hits.some((h) => h.endsWith("/" + t) || h.endsWith(t))) return "tree-path"
  }
  if (corpusHit(t)) return "corpus"
  return null
}

const cites = [...new Set(toks.filter(isPathy).filter((t) => !t.startsWith("--")))]
let ok = 0
const missing: string[] = []
for (const t of cites) { const how = resolves(t); if (how) ok++; else missing.push(t) }

// NEGATIVE CONTROL — plant paths that must NOT resolve.
const control: Array<[string, boolean]> = [
  ["docs/analyzers/javascript.md", true],
  ["docs/analyzers/does-not-exist-planted.md", false],
  ["src/ast/real-javascript-analyzer.ts", true],
  ["src/ast/real-javascript-analyzer-PLANTED.ts", false],
  ["svelte/packages/svelte/src/compiler/utils/compile_diagnostic.js", true],
  ["svelte/packages/svelte/src/PLANTED-NOWHERE.js", false],
]
let controlPass = 0
const controlFailures: string[] = []
for (const [p, want] of control) {
  const got = resolves(p) !== null
  if (got === want) controlPass++
  else controlFailures.push(`control ${p}: expected ${want ? "resolved" : "MISSING"}, got ${got ? "resolved" : "MISSING"}`)
}
console.log(`citations: ${cites.length} distinct path-shaped citations in ${DOC}`)
console.log(`resolved  : ${ok} / ${cites.length}   MISSING ${missing.length}`)
for (const m of missing) console.log(`  MISSING  ${m}`)
console.log(`negative control: ${controlPass}/${control.length} ${controlFailures.length ? "FAIL" : "PASS"}`)
for (const f of controlFailures) console.log(`  ${f}`)
process.exit(missing.length === 0 && controlFailures.length === 0 ? 0 : 1)
