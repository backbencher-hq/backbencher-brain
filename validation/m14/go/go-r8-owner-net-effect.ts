// NET EFFECT TABLE. For every non-external `uses` row on caddy, today's gate outcome vs the
// outcome if (i) the analyzer emitted metadata.owner from Go's receiver clause AND (ii) the
// consumer admitted `struct`. Both the GAIN and any LOSS are counted.
import { classifyEdge } from "../../../script/m14/incoming-rule"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../../../script/m14/owner-channel"
import { parseFile } from "../../../src/ast/pool-worker"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
const root = path.join("<corpus-root>/bb_tests/repositories", "caddy")
const files: string[] = []
const walk = (d: string) => { let e; try { e = readdirSync(d,{withFileTypes:true}) } catch { return }
  for (const x of e) { const p = path.join(d,x.name)
    if (x.isDirectory()) { if (x.name==="testdata"||x.name==="vendor"||x.name.startsWith(".")) continue; walk(p) }
    else if (x.name.endsWith(".go")) files.push(p) } }
walk(root)
const declCount=new Map<string,number>(); const kinds=new Map<string,Set<string>>()
const declPos=new Map<string,{file:string;line:number}[]>(); const recs:any[]=[]; const parsed:any[]=[]
for (const f of files) {
  let r:any; try { r = await parseFile(f, root, {}) } catch { continue }
  for (const s of r.symbols ?? []) { const n=String(s.name??""); if(!n) continue
    declCount.set(n,(declCount.get(n)??0)+1)
    let k=kinds.get(n); if(!k) kinds.set(n,(k=new Set())); k.add(String(s.kind))
    const at=declPos.get(n); const pos={file:f,line:Number(s.line_number??-1)}
    if(!at) declPos.set(n,[pos]); else if(!at.some(d=>d.file===f&&d.line===pos.line)) at.push(pos)
    const kind=String(s.kind)
    if (kind==="struct"||kind==="interface"||s.ownerName)
      recs.push({file:f,name:n,kind,line:Number(s.startLine??0),endLine:Number(s.endLine??0),ownerName:s.ownerName??undefined,superTypes:[]})
  }
  const recvTypes=new Map<string,string>()
  for (const m of readFileSync(f,"utf8").matchAll(/func\s*\(\s*([A-Za-z_]\w*)\s+\*?([A-Za-z_]\w*)(?:\[[^\]]*\])?\s*\)/g)) recvTypes.set(m[1], m[2])
  parsed.push({f,rels:r.relationships??[],recvTypes})
}
const poolsFix=buildOwnerProjectPools(recs.map(r=>r.kind==="struct"?{...r,kind:"class"}:r) as any)
const poolsShip=buildOwnerProjectPools(recs)
const t: Record<string, number> = {}
let n=0
for (const {f,rels,recvTypes} of parsed) for (const e of rels) {
  if (String(e.type)!=="uses") continue
  const tgt=String(e.target??""); if(!tgt) continue
  const md=e.metadata??{}
  if (md.isStdlib===true||md.languageNamespace!==undefined) continue
  const own=(declPos.get(tgt)??[]).filter(d=>d.file===f)
  const today=classifyEdge(declCount,kinds,tgt,null,undefined,false,own.length>0,undefined,f).outcome
  const sel=md.selectorText?String(md.selectorText):""
  const ty=sel?recvTypes.get(sel.slice(0, sel.lastIndexOf("."))):undefined
  // (i) seal alone: owner emitted, consumer as shipped (declines) ; (ii) seal + struct
  const sealed = classifyEdge(declCount,kinds,tgt,null,undefined,false,own.length>0,
     ty?({outcome:ownerChannelVerdict(poolsShip,{type:"uses",target:tgt,owner:ty,srcFile:f,line:Number(e.line_number??0)}).outcome} as any):undefined,f).outcome
  const fixed = classifyEdge(declCount,kinds,tgt,null,undefined,false,own.length>0,
     ty?({outcome:ownerChannelVerdict(poolsFix,{type:"uses",target:tgt,owner:ty,srcFile:f,line:Number(e.line_number??0)}).outcome} as any):undefined,f).outcome
  n++
  t[`today=${today}`]=(t[`today=${today}`]??0)+1
  t[`sealed=${sealed}`]=(t[`sealed=${sealed}`]??0)+1
  t[`sealed+struct=${fixed}`]=(t[`sealed+struct=${fixed}`]??0)+1
  if(today==="resolved"&&sealed!=="resolved") t["LOSS: resolved -> non-resolved (seal alone)"]=(t["LOSS: resolved -> non-resolved (seal alone)"]??0)+1
  if(today==="resolved"&&fixed!=="resolved") t["LOSS: resolved -> non-resolved (seal+struct)"]=(t["LOSS: resolved -> non-resolved (seal+struct)"]??0)+1
  if(today!=="resolved"&&fixed==="resolved") t["GAIN: non-resolved -> resolved (seal+struct)"]=(t["GAIN: non-resolved -> resolved (seal+struct)"]??0)+1
}
console.log(`non-external uses rows = ${n}`)
for (const [k,v] of Object.entries(t).sort()) console.log(`  ${k.padEnd(46)} ${v}`)
