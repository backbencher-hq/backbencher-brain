// Multi-tool criterion-6 probe, index-derived ground truth.
// For each read tool: does its top page contain the known-correct file/symbol?
import { spawnSync } from "node:child_process"
const ROOT="<corpus-root>/SampleApp"; const cwd=process.cwd()
const DB="<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const sql=(q:string)=>(spawnSync("sqlite3",[`file:${DB}?mode=ro`,q],{encoding:"utf8"}).stdout??"").trim()
const run=(tool:string,args:any,to=200_000)=>{
  const r=spawnSync("npx",["tsx","src/cli/index.ts","tool",tool,"--dir",ROOT,"--args",JSON.stringify(args)],
    {cwd,encoding:"utf8",timeout:to,env:{...process.env,BB_NO_AUTO_REFRESH:"1"}})
  return `${r.stdout??""}`
}
// A hub symbol with many callers, single-copy, in app code.
const hubs = sql(`
  SELECT s.name, f.relative_path, COUNT(r.id) AS n
  FROM brain_symbol s
  JOIN brain_file f ON f.id=s.file_id
  LEFT JOIN brain_relationship r ON r.target_symbol_id=s.id AND r.relationship_type='calls'
  WHERE f.relative_path LIKE 'lib/%' AND s.symbol_type='method'
  GROUP BY s.id HAVING n BETWEEN 3 AND 40
  ORDER BY n DESC LIMIT 3`).split("\n").filter(Boolean).map(l=>l.split("|"))

console.log("=== HUB SYMBOLS (for graph/impact/analyze) ===")
for (const [n,f,c] of hubs) console.log(`  ${n}  ${f}  callers=${c}`)

for (const [name, file] of hubs) {
  console.log(`\n--- ${name} (${file}) ---`)
  const g = run("bb_graph",{symbol:name,direction:"callers",maxDepth:3})
  const gi = g.indexOf('"totalCallers"'); 
  console.log(`  bb_graph totalCallers: ${gi>=0 ? g.slice(gi,gi+30).replace(/[^0-9:]|: /g,"") : "?"}`)
  const im = run("bb_impact",{symbol:name})
  const ii = im.indexOf('"shownCount"')
  console.log(`  bb_impact shown: ${ii>=0 ? im.slice(ii,ii+26).replace(/[^0-9:]|: /g,"") : "?"}`)
  const an = run("bb_analyze",{mode:"complexity",target:file})
  console.log(`  bb_analyze complexity ok: ${an.includes('"complexity"') || an.includes("files")}`)
}
