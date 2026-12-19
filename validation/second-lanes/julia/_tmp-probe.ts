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
const symRows=db.prepare(`SELECT r.relationship_type kind,r.target_external tgt,r.metadata md,r.line_number ln,f.relative_path p,s.name sn FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language=? AND r.target_symbol_id IS NULL AND ${GAPS}`).all(L) as any[]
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
console.log("unexplained",rows.length)
const dbSym=new Set((db.prepare(`SELECT name FROM brain_symbol`).all() as any[]).map(r=>String(r.name)))
const fileCache=new Map<string,string[]>()
function lines(p:string){let l=fileCache.get(p);if(!l){try{l=fs.readFileSync(corpusRoot+"/"+p,"utf8").split("\r?\n")}catch{l=[]}fileCache.set(p,l)}return l!}
// normalise line endings
function readLines(p:string){let l=fileCache.get(p);if(!l){try{l=fs.readFileSync(corpusRoot+"/"+p,"utf8").replace(/\r/g,"").split("\n")}catch{l=[]}fileCache.set(p,l)}return l!}
const counts:Record<string,number>={}
for(const r of rows){const t=String(r.tgt);const leaf=t.includes(".")?t.slice(t.lastIndexOf(".")+1):t;(counts[leaf]??=0);counts[leaf]++}
const top=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,40)
for(const [leaf,n] of top){
  // search all corpus for a declaration of leaf at start of line
  let decl:string[]=[]
  // naive global scan expensive; skip
  console.log(`${n}\t${leaf}\tstore=${dbSym.has(leaf)}`)
}
