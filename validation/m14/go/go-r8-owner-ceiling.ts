// THE CEILING UNDER A FIXED CONSUMER. Receiver identifier -> its declared type comes from Go's
// own `func (recv *Type)` clause (structurally exact, no inference). Owner channel run with
// `struct` admitted (the one-line consumer fix). Measures what feeding metadata.owner would BUY
// once the consumer accepts a Go struct owner.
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
  // Go's own receiver clause: func (ident *Type) / func (ident Type)
  const recvTypes=new Map<string,string>()
  for (const m of readFileSync(f,"utf8").matchAll(/func\s*\(\s*([A-Za-z_]\w*)\s+\*?([A-Za-z_]\w*)(?:\[[^\]]*\])?\s*\)/g)) recvTypes.set(m[1], m[2])
  parsed.push({f,rels:r.relationships??[],recvTypes})
}
const pools=buildOwnerProjectPools(recs.map(r=>r.kind==="struct"?{...r,kind:"class"}:r) as any)
const poolsShipped=buildOwnerProjectPools(recs)
let rows=0, withOwner=0, resFixed=0, resShipped=0, amb=0, unres=0; const samples:string[]=[]
for (const {f,rels,recvTypes} of parsed) for (const e of rels) {
  if (String(e.type)!=="uses") continue
  const t=String(e.target??""); if(!t) continue
  const md=e.metadata??{}
  if (md.isStdlib===true||md.languageNamespace!==undefined) continue
  const sel=md.selectorText?String(md.selectorText):""; if(!sel) continue
  rows++
  const recv=sel.slice(0, sel.lastIndexOf("."))
  const ty=recvTypes.get(recv); if(!ty) continue
  withOwner++
  const arg={type:"uses",target:t,owner:ty,srcFile:f,line:Number(e.line_number??0)}
  const vF=ownerChannelVerdict(pools,arg), vS=ownerChannelVerdict(poolsShipped,arg)
  if(vF.outcome==="resolved"){resFixed++; if(samples.length<5)samples.push(`RESOLVED ${t} owner=${ty} ${f.split("/repositories/")[1]}:${e.line_number}`)}
  if(vS.outcome==="resolved")resShipped++
  if(vF.outcome!=="resolved"){ if(vF.outcome==="declined")unres++ }
}
console.log(`selector uses rows                          : ${rows}`)
console.log(`  receiver type derivable from Go's clause  : ${withOwner}`)
console.log(`  owner channel resolves — CONSUMER AS SHIPPED: ${resShipped}`)
console.log(`  owner channel resolves — CONSUMER +struct  : ${resFixed}`)
for(const s of samples) console.log("  "+s)
