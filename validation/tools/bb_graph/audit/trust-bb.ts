// Trustworthiness on bb's OWN index using the already-open store (read-only).
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.cwd()
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  const rows = raw.prepare(`
    SELECT b.name name, f.language lang, COUNT(*) n
      FROM brain_relationship r
      JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
      JOIN brain_symbol sb ON sb.id=b.id AND sb.project_id=r.project_id
      JOIN brain_file f ON f.id=sb.file_id AND f.project_id=r.project_id
     WHERE r.project_id=? AND r.relationship_type='calls' AND f.language IN ('typescript','python','javascript')
     GROUP BY b.name, f.language ORDER BY n DESC LIMIT 12
  `).all(pid) as any[]
  for (const x of rows) {
    try {
      const r: any = await graphTraversal(pid, x.name, { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
      const cc = r.summary?.crossCopy ?? {}
      console.log(`${String(x.name).padEnd(22)} ${String(x.lang).padEnd(11)} stored=${String(x.n).padStart(5)} picked=${String(cc.pickedCallers ?? r.callers.length).padStart(4)} across=${String(cc.callersAcrossCopies).padStart(5)} copies=${cc.nameMatches ?? 1}`)
    } catch (e: any) { console.log(x.name, "->", String(e.message).slice(0,50)) }
  }
  process.exit(0)
}
main()
