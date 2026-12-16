// Probe the 3,538 plain-call unexplained rows (calls with no shape key): sample by
// (a) base/stdlib export-vocab hit, (b) qualified target, (c) bare target not in vocab.
import Database from "better-sqlite3"
import fs from "node:fs"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"
const dbPath = process.argv[2]; const corpusRoot = process.argv[3]
if (!dbPath || !corpusRoot) { console.error("usage: c3-plain-calls-probe.ts <db> <corpus>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true, fileMustExist: true })
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const MARK=":rel:file:"
function pathFromId(id:string){const at=id.indexOf(MARK);if(at<0)return null;const rest=id.slice(at+MARK.length);const c=rest.indexOf(":");return c>0?rest.slice(0,c):null}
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
const langPaths=new Set((db.prepare("SELECT relative_path p FROM brain_file WHERE language='julia'").all() as any[]).map(r=>String(r.p)))
const sym=db.prepare(`SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln, f.relative_path p, s.name sn, s.line_start ls, s.line_end le FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE f.language='julia' AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]
const file=(db.prepare(`SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`).all() as any[]).filter(r=>{const p=pathFromId(r.id);return p!=null&&langPaths.has(p)}).map(r=>{const m=/:([a-z_]+):(\d+)$/.exec(String(r.id));return {...r,p:pathFromId(r.id),ln:r.ln??(m?Number(m[2]):null)}})
const rows=[...sym,...file].filter(r=>{let md:any={};try{md=JSON.parse(r.md||"{}")}catch{};return isUnexplained(md,r.kind)})
const expRows=db.prepare("SELECT r.id, r.target_external tgt, r.source_symbol_id sid FROM brain_relationship r WHERE r.relationship_type='exports'").all() as any[]
const symPath=new Map((db.prepare("SELECT s.id sid, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id").all() as any[]).map(r=>[r.sid,r.p]))
const vocab=new Set<string>()
for(const r of expRows){const p=r.sid!=null?symPath.get(r.sid):pathFromId(String(r.id));if(p&&/^(julia\/)?(base|stdlib|Compiler|JuliaLowering|JuliaSyntax)\//.test(String(p))&&r.tgt){const t=String(r.tgt);vocab.add(t);vocab.add(t.split(".").pop()!)}}
const plain=rows.filter(r=>{let md:any={};try{md=JSON.parse(r.md||"{}")}catch{};return r.kind==="calls"&&!md.isBroadcastCall})
const bare=plain.filter(r=>!String(r.tgt).includes(".")&&!vocab.has(String(r.tgt)))
console.log("plain",plain.length,"bare-not-vocab",bare.length)
const byName=new Map<string,number>()
for(const r of bare) byName.set(String(r.tgt),(byName.get(String(r.tgt))||0)+1)
console.log("distinct bare-not-vocab names:",byName.size)
console.log("top 40:",[...byName.entries()].sort((a,b)=>b[1]-a[1]).slice(0,40).map(([n,c])=>`${n}:${c}`).join(", "))
const fileCache=new Map<string,string[]>()
function lines(p:string){let l=fileCache.get(p);if(!l){try{l=fs.readFileSync(corpusRoot+"/"+p,"utf8").split(/\r?\n/)}catch{l=[]}fileCache.set(p,l)}return l!}
// print 40 samples with source line and enclosing symbol, preferring distinct names
const seen=new Set<string>()
let shown=0
for(const r of bare){const t=String(r.tgt);if(seen.has(t))continue;seen.add(t)
  const line=(lines(r.p)[(r.ln||0)-1]??"").trim()
  console.log(`${t} @ ${r.p}:${r.ln} (${r.sn||"<file>"}) :: ${line.slice(0,120)}`)
  if(++shown>=60)break}
db.close()
