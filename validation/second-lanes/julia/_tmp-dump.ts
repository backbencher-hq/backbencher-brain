import Database from "better-sqlite3"
import fs from "node:fs"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"
const db = new Database(process.argv[2], {readonly:true})
const corpusRoot = process.argv[3]
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const L="julia"
const MARK=":rel:file:"
function pathFromId(id:string){const at=id.indexOf(MARK);if(at<0)return null;const rest=id.slice(at+MARK.length);const c=rest.indexOf(":");return c>0?rest.slice(0,c):null}
const langPaths=new Set((db.prepare(`SELECT relative_path p FROM brain_file WHERE language=?`).all(L) as any[]).map(r=>String(r.p)))
const symRows=db.prepare(`SELECT r.relationship_type kind,r.target_external tgt,r.metadata md,r.line_number ln,f.relative_path p,s.name sn,s.line_start ls,s.line_end le FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language=? AND r.target_symbol_id IS NULL AND ${GAPS}`).all(L) as any[]
const fileRows=(db.prepare(`SELECT r.id,r.relationship_type kind,r.target_external tgt,r.metadata md,r.line_number ln FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]).filter(r=>{const p=pathFromId(r.id);return p!=null&&langPaths.has(p)})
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
const rows=[
 ...symRows.map(r=>({...r,pop:"sym"})),
 ...fileRows.map(r=>{const m=/(\d+)$/.exec(String(r.id));return {...r,pop:"file",p:pathFromId(r.id),ln:r.ln??(m?Number(m[1]):null)}})
].filter(r=>{let md:any={};try{md=JSON.parse(r.md||"{}")}catch{};return isUnexplained(md,r.kind)})
const fileCache=new Map<string,string[]>()
function readLines(p:string){let l=fileCache.get(p);if(!l){try{l=fs.readFileSync(corpusRoot+"/"+p,"utf8").replace(/\r/g,"").split("\n")}catch{l=[]}fileCache.set(p,l)}return l!}
const errMap=new Map<string,{has:number,rep:any[]}>()
for(const p of new Set(rows.map(r=>r.p))){const f=db.prepare(`select has_syntax_errors, error_report from brain_file where relative_path=?`).get(p) as any;let rep:any[]=[];try{rep=JSON.parse(f?.error_report||"[]")}catch{};errMap.set(p,{has:f?.has_syntax_errors??0,rep})}
const out:string[]=["pop\tkind\ttgt\tleaf\tfile\tln\tsrc\tsym\tls\tle\thasErr\tlineInErrRange"]
for(const r of rows){
 const t=String(r.tgt);const leaf=t.includes(".")?t.slice(t.lastIndexOf(".")+1):t
 const src=(readLines(r.p)[(r.ln||0)-1]||"").trim().replace(/\t/g," ")
 const e=errMap.get(r.p)!
 const inErr=e.rep.some((x:any)=>r.ln>=x.range.startLine+1&&r.ln<=x.range.endLine+1)
 out.push([r.pop,r.kind,t,leaf,r.p,r.ln??"",src,r.sn??"",r.ls??"",r.le??"",e.has,inErr?1:0].join("\t"))
}
fs.writeFileSync("validation/second-lanes/julia/_tmp-unexplained.tsv", out.join("\n"))
console.log("wrote", rows.length)
