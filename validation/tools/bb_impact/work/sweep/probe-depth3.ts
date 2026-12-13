// Which symbol does the engine's set lack, relative to my independent walk?
import { join } from "node:path"
const ROOT = process.cwd()
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = ROOT + "/.bbdata-readonly"
const { BrainDatabase } = await import(join(ROOT, "src/brain/database"))
const { graphTraversal } = await import(join(ROOT, "src/intelligence/graph/graph-engine"))
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const REL = ["calls", "instantiates", "extends", "implements"]
const raw: any = await BrainDatabase.getRawInstance(P as any, { readonly: true })
const { walk } = await import("./ground-truth")
const rootId = `${P}:modules/ui/ui/assets/openlayers/ol.js:get:200`
const t = walk(rootId, { maxDepth: 64 })
const engine: any = await graphTraversal(P, "get", { direction: "callers", maxDepth: 5, relationshipTypes: REL, timeBudgetMs: 0 })
const engSet = new Set((engine.callers ?? []).map((e: any) => e.from))
const truthOnly = t.dependents.filter((id) => !engSet.has(id))
const engOnly = [...engSet].filter((id: any) => !t.dependents.includes(id))
console.log('my walk total =', t.dependents.length, '| engine distinct =', engSet.size)
console.log('in MY WALK only:')
for (const id of truthOnly) {
  const row = raw.prepare("SELECT name, symbol_type FROM brain_symbol WHERE id=?").get(id) as any
  const f = raw.prepare("SELECT relative_path FROM brain_file WHERE id=(SELECT file_id FROM brain_symbol WHERE id=?)").get(id) as any
  console.log('   ', row?.name, '(' + row?.symbol_type + ')', f?.relative_path)
}
console.log('in ENGINE only:')
for (const id of engOnly) {
  const row = raw.prepare("SELECT name, symbol_type FROM brain_symbol WHERE id=?").get(id) as any
  console.log('   ', row?.name, '(' + row?.symbol_type + ')')
}
