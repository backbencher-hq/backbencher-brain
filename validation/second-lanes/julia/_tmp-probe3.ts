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
// file info
const fInfo=new Map<string,any>()
function fi(p:string){let v=fInfo.get(p);if(!v){const f=db.prepare(`select has_syntax_errors, line_count, error_report, is_test_file from brain_file where relative_path=?`).get(p) as any;const nSym=(db.prepare(`select count(*) c from brain_symbol s join brain_file f on f.id=s.file_id where f.relative_path=?`).get(p) as any).c;v={err:f?.has_syntax_errors??0,syms:nSym,lines:f?.line_count??0,rep:f?.error_report?JSON.parse(f.error_report):[],test:f?.is_test_file??0};fInfo.set(p,v)}return v}
const cnt={}
function inc(k:string,n=1){cnt[k]=(cnt[k]||0)+n}
for(const r of rows){
  const f=fi(r.p)
  inc("total")
  if(f.err)inc("file-syntax-error"); else inc("file-ok")
  if(f.syms===0)inc("file-zero-symbols")
  if(f.err&&f.syms===0)inc("file-error-and-zero")
  if(f.err&&f.syms>0)inc("file-error-with-syms")
  if(!f.err&&f.syms===0)inc("file-ok-zero")
  // does target appear in error range?
  if(f.err&&f.ln){
    const inErr=f.rep.some((x:any)=>r.ln>=x.range.startLine+1&&r.ln<=x.range.endLine+1)
    if(inErr)inc("row-line-in-error-range")
  }
}
console.log(JSON.stringify(cnt,null,1))
// Zero-symbol files: how many and why
const zeroFiles=[...fInfo.entries()].filter(([p,v])=>v.syms===0)
const zeroByErr:Record<string,number>={}
for(const [p,v] of zeroFiles){const k=v.err?"err":"noerr";zeroByErr[k]=(zeroByErr[k]||0)+1}
console.log("zero files",zeroFiles.length,zeroByErr)
// rows in zero-symbol files
const zeroRows=rows.filter(r=>fi(r.p).syms===0)
const zByFile:Record<string,number>={}
for(const r of zeroRows)zByFile[r.p]=(zByFile[r.p]||0)+1
console.log("top zero-symbol files by rows",Object.entries(zByFile).sort((a,b)=>b[1]-a[1]).slice(0,15))
