// CLASSIFY THE WITHDRAWN HALF OF erlang's `remote-call-module-qualified` class.
//
// The 7601 GAP rows are not one population: 5467 carry `bindingPolicy =
// 'refused-r1-bare-leaf-unscoped'`, written by `applyR1ScopingRefusal` in parallel-indexer.ts. That
// pass was built for BARE-LEAF languages (python/js/ts), where a spelling like `foo` has no file
// identity and an unscoped project-wide qualified-name join is a guess. An erlang remote call is
// spelled `module:function/arity` — it carries its OWN module, so it is not a bare leaf at all.
//
// This script asks, for every withdrawn row, whether the QUALIFIED NAME resolves in the corpus:
//   (a) the corpus exports `module:function/arity` (or the module has -compile(export_all)) —
//       a real cross-file binding the withdrawal DESTROYED;
//   (c) the module is absent from the corpus, or does not export that function —
//       genuinely unresolvable; the withdrawal was correct.
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const db = new Database(process.argv[2]!, { readonly: true })
const corpus = process.argv[3]!

const mods = new Map<string, { file: string; exports: Set<string>; exportAll: boolean }>()
function walk(d: string, o: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, o)
    else if (e.name.endsWith(".erl")) o.push(p)
  }
  return o
}
for (const f of walk(corpus)) {
  const src = fs.readFileSync(f, "utf8")
  const m = /^\s*-module\s*\(\s*([a-zA-Z0-9_@']+)/m.exec(src)
  if (!m) continue
  const ex = new Set<string>()
  const re = /-export\s*\(\s*\[([\s\S]*?)\]\s*\)/g
  let x: RegExpExecArray | null
  while ((x = re.exec(src))) {
    for (const s of x[1]!.split(",")) {
      const t = s.replace(/[\s[\]]/g, "")
      const mm = /^([a-zA-Z0-9_@]+)\/(\d+)$/.exec(t)
      if (mm) ex.add(`${mm[1]}/${mm[2]}`)
    }
  }
  mods.set(m[1]!, { file: path.relative(corpus, f), exports: ex, exportAll: /-compile\s*\(\s*export_all/.test(src) })
}

const rows = db
  .prepare(
    `SELECT r.target_external t FROM brain_relationship r
      WHERE r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'`,
  )
  .all() as { t: string }[]

let a = 0
let c = 0
const ex: string[] = []
for (const r of rows) {
  const m = /^([^:]+):([^/]+)\/(\d+)$/.exec(String(r.t))
  if (!m) {
    c++
    continue
  }
  const mod = mods.get(m[1]!)
  if (mod && (mod.exports.has(`${m[2]}/${m[3]}`) || mod.exportAll)) {
    a++
    if (ex.length < 6) ex.push(`${r.t}  ->  ${mod.file}`)
  } else c++
}
console.log(`withdrawn rows: ${rows.length}`)
console.log(`  (a) qualified call the corpus DOES export (withdrawal destroyed a real binding): ${a}`)
console.log(`  (c) genuinely unresolvable (module/function absent from corpus):                    ${c}`)
for (const e of ex) console.log("   " + e)
