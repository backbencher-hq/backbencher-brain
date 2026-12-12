// PATT-024 impact measurement: of the names the name channel currently clears on,
// how many come ONLY from rows the index itself marks as local/prose occurrences?
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const all: any[] = db.prepare(
  `SELECT DISTINCT target_external ext FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>''`).all()
const localOnly: any[] = db.prepare(
  `SELECT DISTINCT target_external ext FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' AND metadata LIKE '%"localBinding":true%'`).all()
const executable: any[] = db.prepare(
  `SELECT DISTINCT target_external ext FROM brain_relationship WHERE relationship_type IN ${USAGE} AND target_external IS NOT NULL AND target_external<>'' AND (metadata LIKE '%"callExpression"%' OR metadata LIKE '%"isConstructor"%' OR metadata LIKE '%"selectorExpression"%' OR metadata LIKE '%"isImport"%')`).all()
const seg = (s: string) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i+1) : s }
const A = new Set(all.map(r => seg(r.ext))), L = new Set(localOnly.map(r => seg(r.ext))), E = new Set(executable.map(r => seg(r.ext)))
let onlyLocal = 0, onlyExec = 0
for (const n of A) { if (L.has(n) && !E.has(n)) onlyLocal++; if (E.has(n) && !L.has(n)) onlyExec++ }
console.log("distinct names (whole name channel):", A.size)
console.log("names reachable ONLY through local/prose rows:", onlyLocal, `(${(100*onlyLocal/A.size).toFixed(1)}%)`)
console.log("names reachable ONLY through executable rows  :", onlyExec, `(${(100*onlyExec/A.size).toFixed(1)}%)`)
console.log("names in both                                :", [...A].filter(n=>L.has(n)&&E.has(n)).length)
