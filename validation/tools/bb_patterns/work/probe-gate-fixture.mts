// Reproduce the gate's own fixture and inspect SelfThing's edges.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
const MODULES = 6
const root = mkdtempSync(path.join(tmpdir(), "bbprobe-"))
mkdirSync(path.join(root, "src"), { recursive: true })
const pad = (n:number)=>String(n).padStart(4,"0")
for (let m=0;m<MODULES;m++){
  const lines:string[]=[]
  lines.push(`export function dep${pad(m)}_0(): number { return 1 }`)
  lines.push(`export function deadA${pad(m)}(): number { return 1 }`)
  writeFileSync(path.join(root,"src",`m${pad(m)}.ts`), lines.join("\n")+"\n")
}
mkdirSync(path.join(root,"py"),{recursive:true})
writeFileSync(path.join(root,"py","cascade.py"),[
 "class ColourSet:","    @staticmethod","    def stamp():","        return 1","",
 "class SelfThing:","    def __init__(self):","        self.v = 1","",
 "    def own(self):","        return self.v","",
 "def paint():","    return ColourSet.stamp()",""].join("\n"))
writeFileSync(path.join(root,"package.json"), JSON.stringify({name:"probe",private:true},null,2))
const { getProjectId } = await import("../../../../src/cli/index")
const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
const projectId = getProjectId(root)
await indexProjectParallel(projectId, root, {})
console.log("projectId", projectId)
const Database = (await import("better-sqlite3")).default
const db = new Database(process.env.BB_DATA_DIR + "/projects/" + projectId + "/brain.db", { readonly: true })
const rows = db.prepare(`SELECT r.relationship_type rt, sr.name src, sr.symbol_type sst, tr.name tgt, tr.symbol_type tst, r.target_external ext
  FROM brain_relationship r LEFT JOIN brain_symbol sr ON sr.id=r.source_symbol_id LEFT JOIN brain_symbol tr ON tr.id=r.target_symbol_id
  WHERE r.project_id=? AND (sr.name IN ('SelfThing','own','v','paint','stamp') OR tr.name IN ('SelfThing','own','v','paint','stamp') OR r.target_external IN ('own','v','SelfThing'))`).all(projectId) as any[]
for (const r of rows) console.log(`${r.rt.padEnd(12)} ${String(r.src??"-")}(${r.sst??"-"}) -> ${String(r.tgt??"null")}(${r.tst??"-"}) ext=${r.ext??""}`)
