// Why does the ENGINE never find sessionError, at ANY depth?
import { join } from "node:path"
const ROOT = process.cwd(); process.env.BB_NO_AUTO_REFRESH="1"; process.env.BB_DATA_DIR=ROOT+"/.bbdata-readonly"
const { db, isHardNoisePath, isNoiseSymbolName } = await import("./ground-truth")
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const SESS=`${P}:modules/ui/ui/main.js:sessionError:3065`
const LOGOUT=`${P}:modules/ui/ui/main.js:logout:1765`
console.log('sessionError noiseName?', isNoiseSymbolName('sessionError'), '| path main.js noise?', isHardNoisePath('modules/ui/ui/main.js'))
// Is logout itself in the engine's set at depth 6?
const { graphTraversal } = await import(join(ROOT,"src/intelligence/graph/graph-engine"))
const r:any = await graphTraversal(P,"get",{direction:"callers",maxDepth:8,relationshipTypes:["calls","instantiates","extends","implements"],timeBudgetMs:0})
const eng=new Set((r.callers??[]).map((e:any)=>e.from))
console.log('logout in engine set?', eng.has(LOGOUT), '| sessionError in engine set?', eng.has(SESS))
// who calls logout, and is that caller in the set?
const callersOfLogout = db.prepare("SELECT DISTINCT source_symbol_id FROM brain_relationship WHERE project_id=? AND target_symbol_id=? AND relationship_type IN ('calls','instantiates','extends','implements')").all(P,LOGOUT) as any[]
console.log('callers of logout:', callersOfLogout.length)
for (const c of callersOfLogout.slice(0,5)) {
  const n=(db.prepare("SELECT name FROM brain_symbol WHERE id=?").get(c.source_symbol_id) as any)?.name
  console.log('   ',n,'in engine set?',eng.has(c.source_symbol_id),'| in my walk? see below')
}
