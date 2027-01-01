import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f, ss.parameters AS params
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
let n = 0; const out: string[] = []
for (const r of rows) {
  const ce = String(JSON.parse(r.md ?? "{}").calleeExpression ?? "").trim()
  if (ce.startsWith("[")) { n++; if (out.length < 12) out.push(`${ce.split("\n")[0]} @ ${r.f}`) }
}
console.log("bracket rows:", n); console.log(JSON.stringify(out, null, 1))
// print a sample of string/array member sets for a quick check
import * as fs from "node:fs"
const t = fs.readFileSync("node_modules/typescript/lib/lib.es5.d.ts", "utf8")
function members(intf: string): string[] {
  const lines = t.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (l.startsWith(`interface ${intf}`) && (l[`interface ${intf}`.length] === " " || l[`interface ${intf}`.length] === "<" || l[`interface ${intf}`.length] === "{")) {
      // collect until a line that is exactly `}`
      const out: string[] = []
      for (let j = i + 1; j < lines.length; j++) {
        const lj = lines[j]!
        if (lj === "}") break
        const s = lj.trimStart()
        if (s.startsWith("/") || s.startsWith("*")) continue
        let k = 0
        while (k < s.length && /[A-Za-z0-9_$]/.test(s[k]!)) k++
        if (k > 0 && s[k] === "(") out.push(s.slice(0, k))
      }
      return out
    }
  }
  return []
}
console.log("Array members sample:", members("Array").slice(0, 30).join(","))
console.log("String members sample:", members("String").slice(0, 20).join(","))
