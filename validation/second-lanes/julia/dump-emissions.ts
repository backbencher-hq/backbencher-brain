// EMISSIONS DUMPER — the store SUBSTITUTE for julia.
//
// julia has NO lane store (docs/analyzers/julia.md: "This lane has never been indexed"). The protobuf
// and graphql oracles read their analyzer's rows out of `brain.db`; julia has no such table, so this
// dumper writes the analyzer's per-file emissions to JSON *once*, and `oracle-julia.ts` adjudicates
// from that file.
//
// THIS IS THE ONLY FILE THAT TOUCHES THE ANALYZER, and it does so ONLY to obtain the rows the oracle
// will judge — the same role `better-sqlite3` plays in the protobuf oracle. It contains no judgement.
// Every decision in `oracle-julia.ts` is made from SOURCE TEXT it parses itself.
//
//   npx tsx validation/second-lanes/julia/dump-emissions.ts <corpus root> <out.json>
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const corpus = process.argv[2] ?? "<corpus-root>/bb_tests/repositories/julia"
const outPath = process.argv[3] ?? "/tmp/julia-emissions.json"

const files: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) { if (e.name === ".git") continue; walk(p) }
    else if (e.name.endsWith(".jl")) files.push(p)
  }
}
walk(corpus)
files.sort()
console.log(`discovered ${files.length} .jl files under ${corpus}`)

const dump: Record<string, { symbols: Array<{ name: string; kind: string; line: number }>; rels: any[] }> = {}
let parsed = 0, failed = 0
const t0 = Date.now()
for (const f of files) {
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { failed++; continue }
  try {
    const out: any = await ASTEngine.parseFile(f, text)
    dump[rel] = {
      symbols: (out?.symbols ?? []).map((s: any) => ({
        name: String(s.name ?? ""), kind: String(s.kind ?? ""), line: Number(s.line_number ?? 0),
      })),
      rels: (out?.relationships ?? []).map((r: any) => ({
        type: String(r.type ?? ""), target: String(r.target ?? ""),
        line: Number(r.line_number ?? 0), meta: r.metadata ?? {},
      })),
    }
    parsed++
  } catch { failed++ }
  if (parsed % 100 === 0) process.stderr.write(`  parsed ${parsed}/${files.length} (${((Date.now()-t0)/1000).toFixed(0)}s)\n`)
}
fs.writeFileSync(outPath, JSON.stringify(dump))
const totalRels = Object.values(dump).reduce((a, v) => a + v.rels.length, 0)
console.log(`DUMPED ${parsed} files (${failed} failed) · ${totalRels} relationships -> ${outPath}`)
