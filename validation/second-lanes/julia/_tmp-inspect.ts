import Database from "better-sqlite3"
import fs from "node:fs"
const db = new Database(process.argv[2], {readonly:true})
const corpusRoot = process.argv[3]
const names = process.argv.slice(4)

for(const n of names){
  console.log("=== "+n)
  console.log("  store syms:", (db.prepare(`SELECT s.name, f.relative_path p, s.line_start FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.name=? OR s.qualified_name=? LIMIT 8`).all(n,n) as any[]).map(r=>`${r.p}:${r.line_start}`).join(", ")||"(none)")
  // grep corpus
  const roots=fs.readdirSync(corpusRoot)
  const hits:string[]=[]
  const walk=(d:string)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;if(e.isDirectory()){if(e.name===".git")continue;walk(p)}else if(e.name.endsWith(".jl")){const txt=fs.readFileSync(p,"utf8");const lines=txt.split("\n");for(let i=0;i<lines.length;i++){const l=lines[i];if(l.includes(n)){const t=l.trim();if(/^(export|function|macro|struct|mutable struct|abstract type|primitive type|const|@eval|Base\.@deprecate|#)/.test(t)||t.includes("= ")||t.includes(n+"(")||t.includes(":"+n)||t.includes(","+n)){hits.push(p.slice(corpusRoot.length+1)+":"+(i+1)+": "+t.slice(0,120))}}}}}}
  walk(corpusRoot)
  console.log("  corpus hits:", hits.length)
  for(const h of hits.slice(0,12)) console.log("   ",h)
}
