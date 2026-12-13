// ─────────────────────────────────────────────────────────────────────────────────────────────
// STORE-FREE P0/P1 CENSUS — what the ANALYZER can tell us before any store exists.
//
// Dwelling on why this is legitimate: the plan's P1 assigns every GAP row a named cause, and GAP is a
// STORE concept. Until a lane is indexed there are no rows, so a P1 census cannot run. What CAN run is
// the half that decides the rest: every relationship the analyzer emits, by kind, split into
//   EMITTED-WITH-TARGET   the analyzer published a target string
//   and whether that target is a NAME (target-shape) or a path/literal.
// That is the population a store would then have to resolve, and it is the number a P0 row needs
// before any store claim is made. It is explicitly NOT a coverage number and does not pretend to be.
//
// USAGE
//   npx tsx validation/second-lanes/instrument/emission-census.ts <language> <corpusDir> [limit]
// ─────────────────────────────────────────────────────────────────────────────────────────────
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const EXT_BY_LANG: Record<string, RegExp> = {
  clojure: /\.(clj|cljs|cljc)$/,
  solidity: /\.sol$/,
  php: /\.php$/,
  erlang: /\.(erl|hrl)$/,
  lua: /\.lua$/,
  julia: /\.jl$/,
  graphql: /\.(graphql|gql)$/,
  protobuf: /\.proto$/,
  "objective-c": /\.(m|mm|h)$/,
  scala: /\.scala$/,
}

function walk(dir: string, out: string[], cap: number, exts: RegExp) {
  if (out.length >= cap) return
  let ents: fs.Dirent[]
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    if (out.length >= cap) return
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out, cap, exts)
    else if (exts.test(e.name)) out.push(p)
  }
}

const lang = process.argv[2]!
const corpus = process.argv[3]!
const limit = Number(process.argv[4] ?? 60)
if (!lang || !corpus) { console.error("usage: emission-census.ts <language> <corpusDir> [limit]"); process.exit(2) }

const exts = EXT_BY_LANG[lang]
if (!exts) { console.error(`no extension rule for ${lang}`); process.exit(2) }
const files: string[] = []
walk(corpus, files, limit, exts)
if (files.length === 0) { console.error(`NO INPUT: no ${lang} files under ${corpus} — UNMEASURED, not clean`); process.exit(1) }

const byKind = new Map<string, number>()
const byEvidence = new Map<string, number>()
const noTarget = new Map<string, number>()
let rels = 0
let symbols = 0
let parsed = 0
let pathTargets = 0

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  parsed++
  symbols += (out?.symbols ?? []).length
  for (const r of out?.relationships ?? []) {
    rels++
    const k = String(r.type ?? "?")
    byKind.set(k, (byKind.get(k) ?? 0) + 1)
    const ev = r.metadata?.evidenceClass
    if (ev) byEvidence.set(String(ev), (byEvidence.get(String(ev)) ?? 0) + 1)
    const t = typeof r.target === "string" ? r.target : ""
    if (!t) noTarget.set(k, (noTarget.get(k) ?? 0) + 1)
    else if (/[\/]/.test(t) && /\.[A-Za-z0-9]+$/.test(t)) pathTargets++
  }
}

console.log(`== ${lang} emission census (store-free)`)
console.log(`  corpus files found ${files.length} · parsed ${parsed} · symbols ${symbols} · relationships ${rels}`)
console.log(`  targets that are PATH-shaped: ${pathTargets}`)
console.log("  by kind:")
for (const [k, n] of [...byKind.entries()].sort((a, b) => b[1] - a[1]))
  console.log(`    ${k.padEnd(14)} ${String(n).padStart(7)}  no-target ${String(noTarget.get(k) ?? 0).padStart(5)}`)
console.log("  by evidenceClass:")
for (const [k, n] of [...byEvidence.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(22)} ${n}`)
console.log("\n  NOTE: this is an EMISSION census, not a coverage number. No store exists for this lane, so")
console.log("  there are no resolution buckets to report and GAP is UNMEASURED, which is not 0.")
