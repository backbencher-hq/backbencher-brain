import Database from "better-sqlite3"
import fs from "node:fs"
const db=new Database(process.argv[2],{readonly:true})
const GAPS = "json_extract(r.metadata,'$.bindingPolicy') IS NULL AND json_extract(r.metadata,'$.isExternalTarget') IS NULL AND json_extract(r.metadata,'$.externalReason') IS NULL"
const MARK=":rel:file:"
function pathFromId(id:string){const at=id.indexOf(MARK);if(at<0)return null;const rest=id.slice(at+MARK.length);const c=rest.indexOf(":");return c>0?rest.slice(0,c):null}
const langPaths=new Set((db.prepare("SELECT relative_path p FROM brain_file WHERE language='julia'").all() as any[]).map(r=>String(r.p)))
const sym=db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln, f.relative_path p, s.name sn, s.line_start ls, s.line_end le FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language='julia' AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]
const file=(db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]).filter(r=>{const p=pathFromId(r.id);return p!=null&&langPaths.has(p)}).map(r=>({...r,p:pathFromId(r.id),sn:null,ls:null,le:null}))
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
const rows:any[]=[]
for(const r of [...sym,...file]){let md:any={};try{md=JSON.parse(r.md||"{}")}catch{}; if(!isUnexplained(md,r.kind))continue; const tgt=String(r.tgt??""); const leaf=tgt.includes(".")?tgt.slice(tgt.lastIndexOf(".")+1):tgt; rows.push({id:r.id,pop:r.sn?"sym":"file",kind:r.kind,tgt,leaf,p:r.p,ln:r.ln??r.ls,sn:r.sn,ls:r.ls,le:r.le,md})}
console.log("rows",rows.length)
fs.writeFileSync("validation/second-lanes/julia/_tmp-rows.json",JSON.stringify(rows))
