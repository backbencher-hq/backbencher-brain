// LEAD'S QUESTION: is the basis loss broader than IDX-014? Measure EVERY virtual
// generated column over `metadata`, plus `bindingPolicy`, across the operation
// sequence A (full) / B (touch+incremental) / C (mode:post) / D (--force).
//
// The three generated columns are exactly the ones schema-ddl declares:
//   target_basis   <- $.bindingBasis (a DIFFERENT key from evidenceClass)
//   evidence_class <- $.evidenceClass
//   binding_quality<- $.bindingBasis via the tier table
// A column that is derived from the SAME metadata key cannot disagree with it, so the
// question is which KEYS the incremental path fails to stamp — not which columns.
import { readdirSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const DATA = LANE + "/bbdata-conv"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
type Snap = Map<string, { basis: any; ec: any; bq: any; tb: any; pol: any; bound: boolean }>
function snap(): Snap {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const rows = d.prepare(`
      SELECT relationship_type t, target_external te, target_symbol_id tsid,
             json_extract(metadata,'$.bindingBasis') basis,
             json_extract(metadata,'$.evidenceClass') ec,
             json_extract(metadata,'$.bindingPolicy') pol,
             json_extract(metadata,'$.targetBasis') tb_meta,
             target_basis tb, evidence_class eclass, binding_quality bq
      FROM brain_relationship ORDER BY t, te`).all() as any[]
    const m: Snap = new Map()
    for (const r of rows) m.set(`${r.t}/${r.te}`, { basis: r.basis, ec: r.ec, bq: r.bq, tb: r.tb, pol: r.pol, bound: !!r.tsid })
    return m
  } finally { d.close() }
}
function diff(a: Snap, b: Snap, label: string) {
  let n = 0
  console.log(`\n--- ${label} ---`)
  for (const k of a.keys()) {
    const x = a.get(k)!, y = b.get(k)
    if (!y) { console.log(`  ${k}: ROW GONE`); n++; continue }
    const ch: string[] = []
    for (const f of ["basis", "ec", "bq", "tb", "pol", "bound"] as const) if (String(x[f]) !== String(y[f])) ch.push(`${f}: ${JSON.stringify(x[f])} -> ${JSON.stringify(y[f])}`)
    if (ch.length) { n++; console.log(`  ${k}: ${ch.join(" ; ")}`) }
  }
  console.log(`  => ${n}/${a.size} rows differ`)
  return n
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
full()
const A = snap()
console.log("A full index:"); for (const [k, v] of A) console.log(`   ${k.padEnd(24)} basis=${String(v.basis).padEnd(26)} eclass=${String(v.ec).padEnd(20)} tb=${String(v.tb).padEnd(8)} bq=${v.bq} pol=${v.pol}`)
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
call({ path: "src/one.ts", mode: "file" })
const B = snap()
diff(A, B, "B: A -> touch mtime + incremental reindex (IDENTICAL BYTES)")
call({ path: ".", mode: "post" })
const C = snap()
diff(B, C, "C: B -> mode:post (the documented remediation)")
full()
const D = snap()
diff(C, D, "D: C -> full --force reindex")
console.log("\n=== A/B/C/D CONVERGENCE (identical bytes must give identical derived values) ===")
for (const [label, s] of [["A", A], ["B", B], ["C", C], ["D", D]] as const) {
  const vals = [...s.values()]
  console.log(`  ${label}: distinct basis values=${JSON.stringify([...new Set(vals.map((v) => v.basis))])}  distinct bq=${JSON.stringify([...new Set(vals.map((v) => v.bq))].sort((x: any, y: any) => x - y))}  distinct eclass=${JSON.stringify([...new Set(vals.map((v) => v.ec))])}`)
}
const same = (x: Snap, y: Snap) => [...x.keys()].every((k) => JSON.stringify(x.get(k)) === JSON.stringify(y.get(k)))
console.log(`\n  A==B: ${same(A, B)}   A==C: ${same(A, C)}   A==D: ${same(A, D)}   A==B==C==D: ${same(A, B) && same(A, C) && same(A, D)}`)
