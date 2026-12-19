import Database from "better-sqlite3"
import fs from "node:fs"
const db = new Database(process.argv[2], {readonly:true})
const GAPS = "json_extract(r.metadata,'$.bindingPolicy') IS NULL AND json_extract(r.metadata,'$.isExternalTarget') IS NULL AND json_extract(r.metadata,'$.externalReason') IS NULL"
const MARK=":rel:file:"
function pathFromId(id:string){const at=id.indexOf(MARK);if(at<0)return null;const rest=id.slice(at+MARK.length);const c=rest.indexOf(":");return c>0?rest.slice(0,c):null}
const langPaths=new Set((db.prepare(`SELECT relative_path p FROM brain_file WHERE language='julia'`).all() as any[]).map(r=>String(r.p)))
const symRows=db.prepare(`SELECT r.id rid,r.relationship_type kind,r.target_external tgt,r.metadata md,r.line_number ln,f.relative_path p,s.name sn,s.line_start ls,s.line_end le FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language='julia' AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]
const fileRows=(db.prepare(`SELECT r.id,r.relationship_type kind,r.target_external tgt,r.metadata md,r.line_number ln FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]).filter(r=>{const p=pathFromId(r.id);return p!=null&&langPaths.has(p)}).map(r=>({...r,p:pathFromId(r.id)}))
function isUnexplained(md:any,kind:string){
 if(md?.localBinding===true||md?.localBinding===1)return false
 if(md?.isForeignCall===true||md?.ffi===1||typeof md?.foreignSymbol==="string")return false
 if(md?.isMacroCall===true)return false
 if(md?.isWhereBound===true)return false
 if(md?.isFieldRead===true||md?.isOperatorMember===true)return false
 if(md?.isExternal===true)return false
 if(md?.isJuliaInclude===true||typeof md?.partPath==="string")return false
 if(md?.isImport===true||md?.importForm!==undefined)return false
 if(kind==="contains"||kind==="extends"||kind==="part_of")return false
 return true
}
const rows=[...symRows,...fileRows].filter(r=>{let md:any={};try{md=JSON.parse(r.md||"{}")}catch{};return isUnexplained(md,r.kind)})
const rv=JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-rvocab.json","utf8")).sources as Record<string,string>
const leafOf=(t:string)=>t.includes(".")?t.slice(t.lastIndexOf(".")+1):t
const res=rows.filter(r=>rv[leafOf(String(r.tgt))]===undefined)
console.log("residual after runtime vocab:",res.length,"distinct targets",new Set(res.map(r=>String(r.tgt))).size)
// store symbols for residual leaves
const symNames=new Map<string,number>()
for(const r of db.prepare("SELECT name, count(*) c FROM brain_symbol GROUP BY name").all() as any[]) symNames.set(String(r.name),Number(r.c))
let withStoreSym=0
for(const r of res) if((symNames.get(leafOf(String(r.tgt)))||0)>0) withStoreSym++
console.log("residual rows whose leaf exists as some brain_symbol name:",withStoreSym)
// by kind+pop
const by=new Map<string,number>()
for(const r of res){const k=(r.rid? (r.sn?'sym':'file'):'file')+"|"+r.kind;by.set(k,(by.get(k)||0)+1)}
console.log([...by].sort((a,b)=>b[1]-a[1]))
// qualified vs bare
console.log("qualified:",res.filter(r=>String(r.tgt).includes(".")).length,"bare:",res.filter(r=>!String(r.tgt).includes(".")).length)
// residual by file top
const byf=new Map<string,number>(); for(const r of res) byf.set(r.p,(byf.get(r.p)||0)+1)
console.log("top files:",[...byf].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([f,n])=>n+" "+f).join("\n"))
// residual by kind
const bk=new Map<string,number>(); for(const r of res) bk.set(r.kind,(bk.get(r.kind)||0)+1)
console.log("kinds",[...bk])
// save residual rows minimal for further analysis
fs.writeFileSync("validation/second-lanes/julia/_tmp-residual.json", JSON.stringify(res.map(r=>({pop:r.sn?"sym":"file",kind:r.kind,tgt:r.tgt,leaf:leafOf(String(r.tgt)),p:r.p,ln:r.ln??r.ls??null,sn:r.sn??null,ls:r.ls??null,le:r.le??null,md:r.md}))))
