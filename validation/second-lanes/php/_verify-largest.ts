// VERIFY the largest census bucket: `member-on-declared-owner-not-bound` (6,710 rows) and its sibling
// `member-owner-not-in-population` (629). A bucket that is NAMED but WRONG is worse than unexplained,
// so both claims are checked per row against the store.
//   claim 1  metadata.ownerIdentity IS a qualified_name the php population publishes
//   claim 2  the member (the edge's target spelling) is NOT declared on that owner's file
//   npx tsx validation/second-lanes/php/_verify-largest.ts <brain.db> [limit]
import Database from "better-sqlite3"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const db = new Database(process.argv[2]!, { readonly: true })
const LIMIT = Number(process.argv[3] ?? 15)
const OFFSET = Number(process.argv[4] ?? 0)
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

const ownerPath = new Map<string, { path: string; qn: string; line: number }>()
const members = new Map<string, Set<string>>()
for (const r of q(`SELECT lower(s.qualified_name) qn, f.relative_path p, s.line_start l FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='php' AND s.qualified_name IS NOT NULL`)) {
  if (!ownerPath.has(r.qn)) ownerPath.set(r.qn, { path: r.p, qn: r.qn, line: r.l })
}
for (const r of q(`SELECT f.relative_path p, lower(s.name) n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='php'`)) {
  if (!members.has(r.p)) members.set(r.p, new Set())
  members.get(r.p)!.add(r.n)
}

const rows = q(
  `SELECT s.name sname, s.qualified_name sqn, f.relative_path fp, s.line_start sl,
          r.relationship_type kind, r.target_external tgt, r.metadata md
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='php' AND r.target_symbol_id IS NULL AND ${GAPS}
     AND json_extract(r.metadata,'$.isAttribute') IS NULL
     AND json_extract(r.metadata,'$.phpMemberReference')=1
     AND json_extract(r.metadata,'$.ownerIdentity') IS NOT NULL
   ORDER BY r.id LIMIT ? OFFSET ?`,
  LIMIT, OFFSET,
)

let okA = 0, okB = 0, bad = 0
for (const r of rows) {
  const j = JSON.parse(r.md)
  const owner = String(j.ownerIdentity ?? "").toLowerCase()
  const mem = String(r.tgt ?? "").toLowerCase()
  const o = ownerPath.get(owner)
  const onOwner = o ? (members.get(o.path)?.has(mem) ?? false) : false
  const bucket = o ? (onOwner ? "MIS-CLASSIFIED(member IS on owner)" : "member-on-declared-owner-not-bound") : "member-owner-not-in-population"
  if (o && !onOwner) okA++
  else if (!o) okB++
  else bad++
  console.log(`\n${r.kind} -> ${JSON.stringify(r.tgt)}   bucket=${bucket}`)
  console.log(`  source file           ${r.fp}:${r.sl}  (${r.sqn ?? r.sname})`)
  console.log(`  metadata keys used    owner=${JSON.stringify(j.owner)} ownerIdentity=${JSON.stringify(j.ownerIdentity)}`)
  console.log(`  claim1 owner declared ${o ? "YES qn=" + o.qn + " @" + o.path + ":" + o.line : "NO (not in population)"}`)
  console.log(`  claim2 member absent  ${o ? (onOwner ? "FAIL — member IS declared on that owner" : "PASS") : "n/a"}`)
  console.log(`  members declared on owner file: ${o ? [...(members.get(o.path) ?? [])].filter((m) => m.includes(mem)).slice(0, 5).join(", ") || "(none matching)" : "n/a"}`)
}
console.log(`\nSAMPLED ${rows.length} · bucket-A confirmed ${okA} · bucket-B confirmed ${okB} · MIS-CLASSIFIED ${bad}`)
db.close()
process.exit(bad === 0 ? 0 : 1)
