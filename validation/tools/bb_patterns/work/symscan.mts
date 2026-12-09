// Can the symbol universe query drop the brain_file join? It needs file's
// relative_path/language/id — all of which the engine can join in JS from the
// `files` array it already loads. Measure both shapes fairly.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const TYPES = ['function','method','class','interface','struct','enum']
const ph = TYPES.map(() => "?").join(",")
const joined = db.prepare(`SELECT s.id, s.name, s.symbol_type AS symbolType, COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, f.relative_path AS file, f.id AS fileId, f.language AS language FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN (${ph})`)
const bare = db.prepare(`SELECT s.id, s.name, s.symbol_type AS symbolType, COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, s.file_id AS fileId FROM brain_symbol s WHERE s.project_id = ? AND s.symbol_type IN (${ph})`)
const args = [projectId, ...TYPES]
const a: number[] = [], b: number[] = []
for (let r = 0; r < 4; r++) {
  const order = r % 2 === 0 ? ["j", "b"] : ["b", "j"]
  for (const k of order) {
    const t = performance.now()
    const rows = k === "j" ? joined.all(...args) : bare.all(...args)
    const d = performance.now() - t
    if (r > 0) (k === "j" ? a : b).push(d)
  }
}
const med = (x: number[]) => { const s = [...x].sort((p, q) => p - q); return s[Math.floor(s.length / 2)] | 0 }
console.log(`joined : ${a.map((x) => x | 0).join(", ")} ms  median ${med(a)}`)
console.log(`bare   : ${b.map((x) => x | 0).join(", ")} ms  median ${med(b)}`)
console.log(`bare rows: ${(bare.all(...args) as any[]).length}   joined rows: ${(joined.all(...args) as any[]).length}`)
