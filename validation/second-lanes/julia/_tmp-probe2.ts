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
// file characteristics
const fileInfo=new Map<string,any>()
for(const r of rows){
  if(!fileInfo.has(r.p)){
    const f=db.prepare(`select has_syntax_errors, line_count, is_test_file from brain_file where relative_path=?`).get(r.p) as any
    const nSym=(db.prepare(`select count(*) c from brain_symbol s join brain_file f on f.id=s.file_id where f.relative_path=?`).get(r.p) as any).c
    fileInfo.set(r.p,{err:f?.has_syntax_errors??0,syms:nSym,lines:f?.line_count??0,test:f?.is_test_file??0})
  }
}
let noSym=0, errFiles=0, rust=0
const fileCounts:Record<string,number>={}
for(const r of rows){fileCounts[r.p]=(fileCounts[r.p]||0)+1}
let noSymRows=0, errRows=0
for(const [p,n] of Object.entries(fileCounts)){const fi=fileInfo.get(p)!;if(fi.syms===0){noSymRows+=n;noSym++}if(fi.err){errRows+=n;errFiles++}}
console.log(`files with rows: ${Object.keys(fileCounts).length}; zero-symbol files ${noSym} carry ${noSymRows} rows; has_syntax_errors files ${errFiles} carry ${errRows} rows`)
// count rows where file in corpus but parse error
// check whether target appears as declaration in same file using simple patterns
const declCounts:Record<string,number>={}
const examples:Record<string,string[]>={}
const fileLines=new Map<string,string[]>()
function readLines(p:string){let l=fileLines.get(p);if(!l){try{l=fs.readFileSync(corpusRoot+"/"+p,"utf8").replace(/\r/g,"").split("\n")}catch{l=[]}fileLines.set(p,l)}return l!}
function isDeclLine(line:string, name:string):boolean{
  const esc=name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")
  const re=new RegExp(`^\\s*(?:function\\s+|macro\\s+|struct\\s+|mutable\\s+struct\\s+|abstract\\s+type\\s+|primitive\\s+type\\s+|const\\s+|)(?:@[A-Za-z_.]+\\s+)*${esc}\\s*(?:\\(|\\{|<|\\s*=|$|\\b)`)
  return re.test(line)
}
// global search across all files for declaration of leaf name (slow: 2064 names * 1970 files) — build index once
const allFiles=(db.prepare(`select relative_path p from brain_file where language='julia'`).all() as any[]).map(r=>String(r.p))
// Build declaration index per name encountered
const targetSet=new Set(rows.map(r=>String(r.tgt)))
const leaves=new Set<string>(); for(const t of targetSet){leaves.add(t.includes(".")?t.slice(t.lastIndexOf(".")+1):t)}
const declByLeaf=new Map<string,string[]>()
// Instead scan each file once and look for names
const leafList=[...leaves]
const leafSet=leaves
// build quick map of first tokens
for(const p of allFiles){
  const lines=readLines(p)
  for(let i=0;i<lines.length;i++){
    const line=lines[i]
    const trimmed=line.trimStart()
    if(trimmed.startsWith("#"))continue
    // quick token scan: find identifiers followed by ( or struct etc.
    // Use simple extraction of leading declaration name
    let m=/^\s*(?:@[A-Za-z_.]+\s+)*(?:function|macro|struct|mutable\s+struct|abstract\s+type|primitive\s+type|const)?\s*([A-Za-z_][A-Za-z0-9_!]*)\s*(?:\(|\{|\s*=|$)/.exec(line)
    if(m&&leafSet.has(m[1])){const k=m[1];if(!declByLeaf.has(k))declByLeaf.set(k,[]);declByLeaf.get(k)!.push(p+":"+(i+1))}
    // also short form: name(args) = 
    let m2=/^\s*(?:@[A-Za-z_.]+\s+)*([A-Za-z_][A-Za-z0-9_!]*)\s*\([^)]*\)\s*(?:::[^=]+)?=/.exec(line)
    if(m2&&leafSet.has(m2[1])){const k=m2[1];if(!declByLeaf.has(k))declByLeaf.set(k,[]);declByLeaf.get(k)!.push(p+":"+(i+1))}
  }
}
let withDecl=0, withDeclRows=0, noDecl=0, noDeclRows=0
let sameFileDecl=0,sameFileRows=0, otherFileDecl=0, otherFileRows=0
const matchByKind:Record<string,Record<string,number>>={}
for(const r of rows){
  const t=String(r.tgt);const leaf=t.includes(".")?t.slice(t.lastIndexOf(".")+1):t
  const d=declByLeaf.get(leaf)
  const ok=d&&d.length>0
  const k=r.kind
  ;(matchByKind[k]??={exists:0,absent:0})
  if(ok){withDeclRows++;matchByKind[k].exists++}else{noDeclRows++;matchByKind[k].absent++}
  if(ok){
    const same=d!.some(x=>x.startsWith(r.p+":"))
    if(same){sameFileRows++;matchByKind[k].sameFile=(matchByKind[k].sameFile||0)+1}
    else {otherFileRows++;matchByKind[k].otherFile=(matchByKind[k].otherFile||0)+1}
  }
}
console.log(`rows whose leaf matches a declaration line somewhere in corpus: ${withDeclRows} (distinct gives ${[...leaves].filter(l=>declByLeaf.has(l)).length}/${leaves.size})`)
console.log(`  with same-file declaration: ${sameFileRows}; other-file only: ${otherFileRows}; no declaration line: ${noDeclRows}`)
console.log(JSON.stringify(matchByKind,null,1))
