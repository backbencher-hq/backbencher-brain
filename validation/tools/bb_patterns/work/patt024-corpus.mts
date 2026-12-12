// PATT-024 end-to-end on a REAL corpus: run the shipped predicate against the stored
// rows and report exactly which names it stops clearing on, plus what those rows are.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const EXEC = `(metadata LIKE '%"callExpression"%' OR metadata LIKE '%"isConstructor"%' OR metadata LIKE '%"selectorExpression"%' OR metadata LIKE '%"isImport"%' OR metadata LIKE '%"isMessageExpression"%') AND (metadata IS NULL OR metadata NOT LIKE '%"localBinding":true%')`
const q = (where: string) => db.prepare(`SELECT DISTINCT target_external e, metadata m FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' ${where}`).all() as any[]
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const before = new Set(q("").map(r => seg(r.e)))
const after = new Set(q(`AND ${EXEC}`).map(r => seg(r.e)))
const dropped = [...before].filter(n => !after.has(n))
console.log("names cleared BEFORE:", before.size)
console.log("names cleared AFTER :", after.size)
console.log("names no longer clear:", dropped.length, `(${(100 * dropped.length / before.size).toFixed(1)}%)`)
// What do the dropped rows actually record? This is the evidence a reader needs.
const droppedSet = new Set(dropped)
const rows = q("").filter(r => droppedSet.has(seg(r.e)))
const reasons = new Map<string, number>()
const pick = (m: string) => {
  try { const o = JSON.parse(m) } catch { return }
}
for (const r of rows) {
  let key = "no-metadata"
  try {
    const o = JSON.parse(r.m)
    if (o.localBinding === true) key = "localBinding:true"
    else if (o.relationshipType) key = "no-executable-flag(" + o.relationshipType + ")"
    else key = "no-executable-flag"
  } catch { key = "no-metadata" }
  reasons.set(key, (reasons.get(key) ?? 0) + 1)
}
console.log("why each dropped name stopped clearing:")
for (const [k, v] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) console.log(`   ${k}: ${v}`)
console.log("sample dropped names:", dropped.slice(0, 12).join(", "))
