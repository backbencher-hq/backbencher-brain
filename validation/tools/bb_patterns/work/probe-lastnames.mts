process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const rows = db.prepare(`SELECT r.target_external AS ext FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0 AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred'`).all(PROJ, ...USAGE) as any[]
const last = new Set<string>()
for (const r of rows) { const p = r.ext.split("\u0000"); last.add(p[p.length-1]) }
const cleared = JSON.parse(readFileSync("cleared177.json", "utf8"))
const viaLast = cleared.filter((c: any) => last.has(c.symbol))
console.log("cleared by LAST-segment rule:", viaLast.length)
for (const c of viaLast) console.log("  ", String(c.symbol).padEnd(30), c.file + ":" + c.line)
