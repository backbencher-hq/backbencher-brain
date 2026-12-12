import { DatabaseSync } from "node:sqlite"
import { readFileSync } from "node:fs"
const src = readFileSync("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans.ts", "utf8")
const m = src.match(/const NON_DECLARING_ROW_SQL = `([^`]+)`/)
if (!m) { console.log(JSON.stringify({ error: "predicate not found" })); process.exit(0) }
const PRED = m[1].replace(/r\./g, "")
const USAGE = "('uses','calls','references','instantiates','imports','exports','mixes_in','part_of')"
const db = new DatabaseSync(process.argv[2], { readOnly: true })
const seg = (s) => { const i = s.lastIndexOf("\u0000"); return i >= 0 ? s.slice(i + 1) : s }
const names = (w) => new Set(db.prepare("SELECT DISTINCT target_external e FROM brain_relationship WHERE relationship_type IN " + USAGE + " AND target_external IS NOT NULL AND target_external<>'' " + w).all().map(r => seg(r.e)))
const before = names("")
const after = names("AND " + PRED)
const dropped = [...before].filter(n => !after.has(n))
const overCleared = dropped.filter(n => after.has(n))
console.log(JSON.stringify({ before: before.size, after: after.size, dropped: dropped.length, overCleared: overCleared.length }))
