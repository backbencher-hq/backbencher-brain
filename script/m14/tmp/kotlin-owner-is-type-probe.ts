/** ARE THE "DISTINCT OWNERS" OF AN AMBIGUOUS LEAF ACTUALLY TYPES, OR PACKAGES? */
import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const dir = path.join(CR, "Exposed")
const WANT = ["assertEquals","selectAll","where","withTables","insert","append","assertTrue","integer","select","count","map","varchar"]
const KIND = new Map<string, string>()
const owners = new Map<string, Set<string>>()
const kinds = new Map<string, string>()
async function main(){
  const files = execFileSync("git",["-C",dir,"ls-files","-z"],{encoding:"utf8",maxBuffer:1<<28}).split("\0").filter(f=>f.endsWith(".kt")||f.endsWith(".kts"))
  for(const f of files){
    let r:any; try{r=await (parseFile as any)(path.join(dir,f),dir)}catch{continue}
    if(!r||r.fallback) continue
    for(const s of r.symbols??[]){
      const n=String(s?.name??""); if(!WANT.includes(n)) continue
      let set=owners.get(n); if(!set) owners.set(n,set=new Set())
      set.add(String(s.ownerName??""))
      kinds.set(n, String(s.kind))
    }
  }
  for(const w of WANT){
    const o=[...(owners.get(w)??[])]
    const looksLikePackage=o.filter(x=>!x||/^[a-z]/.test(x))
    const looksLikeType=o.filter(x=>x&&/^[A-Z]/.test(x))
    console.log(`${w} (kind=${kinds.get(w)}): ${o.length} owners | package-ish ${looksLikePackage.length} | Type-ish ${looksLikeType.length}`)
    console.log(`    e.g. ${o.slice(0,3).join(" | ")}`)
  }
}
main()
