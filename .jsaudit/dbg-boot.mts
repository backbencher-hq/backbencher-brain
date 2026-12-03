import { execFileSync } from "node:child_process"
import { readFileSync, existsSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"
const CR="/home/ishaq2321/bb_tests/repositories", REPO="bootstrap"
const dir=path.join(CR,REPO)
const files=execFileSync("git",["-C",dir,"ls-files"],{encoding:"utf8",maxBuffer:64e6}).split("\n").filter(f=>/\.(js|mjs|cjs|jsx)$/.test(f))
const parser=await getParser("javascript"); const a=new RealJavaScriptAnalyzer()
const recs:any[]=[]; const h=new Map<string,string[]>()
for(const rel of files){const abs=path.join(dir,rel); if(!existsSync(abs))continue
  let src="";try{src=readFileSync(abs,"utf8")}catch{continue}
  let res:any;try{res=a.analyze(parser.parse(src).rootNode,src,abs,undefined)}catch{continue}
  for(const s of (res.symbols??[]) as any[]) recs.push({file:abs,name:s.name,kind:s.kind,line:s.range?.startLine??0,endLine:s.range?.endLine??0,ownerName:s.ownerName??s.scope??null,superTypes:[]as string[]})
  for(const r of (res.relationships??[]) as any[]) if(r.type==="extends"&&r.source)(h.get(String(r.source))??(h.set(String(r.source),[]),h.get(String(r.source))!)).push(String(r.target))
}
const ps=buildOwnerProjectPools(recs)
console.log("superTypesByKey(as shipped)=",ps.superTypesByKey.size)
console.log("classLikeByName has BaseComponent?", ps.classLikeByName.get("BaseComponent")?.length ?? 0)
console.log("classLikeByName has Modal?", ps.classLikeByName.get("Modal")?.length ?? 0)
console.log("h(BaseComponent)=",JSON.stringify(h.get("BaseComponent")))
const modalFile=[...recs].find(r=>r.name==="Modal"&&r.file.includes("dist/modal.js"))
console.log("Modal rec:",JSON.stringify(modalFile))
const key=`${modalFile.file}\u0000Modal\u0000${modalFile.line}`
console.log("Modal ownerKey:",JSON.stringify(key))
console.log("members of Modal key:",[...(ps.membersByOwnerKey.get(key)??new Map()).keys()].slice(0,8))
console.log("planted superTypesByKey would be:",[...h].slice(0,5))
