import Database from "better-sqlite3"
import { existsSync, readFileSync } from "node:fs"
const DB=".tmp-js-lane/bb-js-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db"
const ROOT=".corpus/react"
const db=new Database(DB,{readonly:true})
const proj=(db.prepare("SELECT project_id FROM brain_file LIMIT 1").get()).project_id
const exts=[".js",".jsx",".mjs",".cjs"]
const TAIL=/:([a-z_]+):(\d+)(?::.*)?$/;
function pathOf(id){const m=":rel:file:"; const a=id.indexOf(m); if(a<0)return null; const rest=id.slice(a+m.length); const t=TAIL.exec(rest); if(!t)return null; const b=rest.slice(0,t.index); const c=b.indexOf(":"); if(c<=0)return null; return b.slice(0,c)}
const isGap=(md)=>md!=null&&md.bindingPolicy==null&&md.isExternalTarget==null&&md.externalReason==null
const gap=[]
for(const r of db.prepare(`SELECT r.id,r.relationship_type t,r.target_external tgt,r.metadata md,sf.relative_path srcPath FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language='javascript' AND r.target_symbol_id IS NULL`).all(proj)){
  let md=null; try{md=JSON.parse(r.md??"null")}catch{}
  if(isGap(md)) gap.push({...r,md,srcPath:r.srcPath})
}
for(const r of db.prepare(`SELECT r.id,r.relationship_type t,r.target_external tgt,r.metadata md,NULL srcPath FROM brain_relationship r WHERE r.project_id=? AND r.target_symbol_id IS NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id NOT IN (SELECT id FROM brain_symbol))`).all(proj)){
  const p=pathOf(String(r.id)); if(!p) continue
  if(!exts.some(e=>p.toLowerCase().endsWith(e))) continue
  let md=null; try{md=JSON.parse(r.md??"null")}catch{}
  if(isGap(md)) gap.push({...r,md,srcPath:p})
}
const leafOf=(t)=>t.includes(":")?t.slice(t.lastIndexOf(":")+1):t
const seSet=new Set(db.prepare("SELECT relative_path rp FROM brain_file WHERE project_id=? AND has_syntax_errors=1").all(proj).map(r=>r.rp))
const textCache=new Map()
function text(rp){ if(!textCache.has(rp)){ const p=ROOT+"/"+rp; let t=""; if(existsSync(p)){ try{t=readFileSync(p,"utf8")}catch{} } textCache.set(rp,t) } return textCache.get(rp) }
const symNames=new Set(db.prepare("SELECT DISTINCT name FROM brain_symbol").all().map(r=>r.name))
const R_TOP=/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=|^(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:opaque\s+)?type\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)|^declare\s+(?:export\s+)?(?:var|let|const|function|class|type|module|opaque\s+type)\s+([A-Za-z_$][\w$]*)/gm
const R_EXPBRACE=/(?:^|\n)\s*export\s*\{([^}]*)\}/g
const topCache=new Map()
function topDecls(rp){ if(!topCache.has(rp)){ const t=text(rp); const s=new Set()
  for(const m of t.matchAll(R_TOP)){ const n=m[1]||m[2]||m[3]||m[4]||m[5]||m[6]; if(n) s.add(n) }
  for(const m of t.matchAll(R_EXPBRACE)){ for(const part of m[1].split(",")){ const nm=part.trim().split(/\s+as\s+/).pop().trim(); if(/^[A-Za-z_$][\w$]*$/.test(nm)) s.add(nm) } }
  topCache.set(rp,s) } return topCache.get(rp) }
const GLOBAL=/^(window|document|globalThis|self|global|process|console|module|exports|require|__dirname|__filename|Buffer|setTimeout|clearTimeout|setInterval|clearInterval|setImmediate|clearImmediate|queueMicrotask|structuredClone|fetch|Request|Response|Headers|URL|URLSearchParams|TextEncoder|TextDecoder|AbortController|AbortSignal|Event|EventTarget|CustomEvent|MessageChannel|MessagePort|Worker|navigator|location|history|localStorage|sessionStorage|performance|crypto|atob|btoa|requestAnimationFrame|cancelAnimationFrame|getComputedStyle|Error|TypeError|RangeError|SyntaxError|ReferenceError|Promise|Object|Array|String|Number|Boolean|Symbol|BigInt|Math|Date|RegExp|JSON|Map|Set|WeakMap|WeakSet|WeakRef|Proxy|Reflect|Function|ArrayBuffer|SharedArrayBuffer|DataView|isNaN|isFinite|parseInt|parseFloat|encodeURIComponent|decodeURIComponent|encodeURI|decodeURI|eval|TransformStream|ReadableStream|WritableStream|AsyncLocalStorage|\$FlowFixMe|Iterator|Iterable|AsyncIterable|Generator|AsyncGenerator|Writable)$/
// other SE file decls (union)
const seDeclNames=new Set()
for(const rp of seSet){ for(const n of topDecls(rp)) seDeclNames.add(n) }
const se=gap.filter(g=>seSet.has(g.srcPath)); const clean=gap.filter(g=>!seSet.has(g.srcPath))
const cats=["known_in_store","guard_dispositioned","declared_in_own_file","declared_in_other_se_file","receiver_member_access","corpus_boundary_global","leaf_occurs_own_file_not_decl", "leaf_absent_own_file"]
const tally=(rows)=>rows.reduce((a,g)=>{a[cat(g)]++;return a}, Object.fromEntries(cats.map(c=>[c,0])))
const rule=rows=>{ for(const g of rows){ const leaf=leafOf(String(g.tgt||"")); const md=g.md||{}
  if(symNames.has(leaf)) return "known_in_store"; if(md.bindReason) return "guard_dispositioned";
  if(topDecls(g.srcPath).has(leaf)) return "declared_in_own_file";
  const member = md.isFieldAccess===true||md.isFieldAccess===1||md.isFieldAccess==="true"||md.receiverRoot!=null||md.callReceiver!=null||md.calleeReceiver!=null||String(g.tgt||"").includes(".")
  if(member) return "receiver_member_access";
  if(GLOBAL.test(leaf)) return "corpus_boundary_global";
  if(seDeclNames.has(leaf)) return "declared_in_other_se_file";
  const own=text(g.srcPath);
  if(new RegExp("(?:^|[^A-Za-z0-9_$])"+leaf.replace(/[$]/g,"\\$")+"(?:[^A-Za-z0-9_$]|$)").test(own)) return "leaf_occurs_own_file_not_decl";
  return "leaf_absent_own_file"; } }
function cat(g){ return rule([g]) }
const C={}
for(const g of gap){ C[cat(g)]=(C[cat(g)]??0)+1 }
const seC={}, clC={}
for(const g of se){ const c=cat(g); seC[c]=(seC[c]??0)+1 }
for(const g of clean){ const c=cat(g); clC[c]=(clC[c]??0)+1 }
console.log(JSON.stringify(C,null,1))
console.log("sum:",Object.values(C).reduce((a,b)=>a+b,0))
console.log("SE-sourced:",JSON.stringify(seC))
console.log("clean-sourced:",JSON.stringify(clC))
db.close()
