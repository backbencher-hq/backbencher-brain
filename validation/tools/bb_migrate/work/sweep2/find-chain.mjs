// Find a cohort with a LONG dependency chain (few/no cycles) so the ORDER itself is
// doing the work, and a cyclic one. Reports both so the sweep tests what it claims.
import Database from "better-sqlite3"
const db=new Database(process.env.DB,{readonly:true})
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const rows=db.prepare(`SELECT source_symbol_id s, target_symbol_id t FROM brain_relationship WHERE project_id=? AND source_symbol_id IS NOT NULL AND target_symbol_id IS NOT NULL`).all(P)
const edges=rows.filter(r=>r.s!==r.t)
// longest chain via DFS over dependency direction (dependent -> dependency)
const out=new Map()
for(const r of edges){ (out.get(r.s)??out.set(r.s,[]).get(r.s)).push(r.t) }
let best=[],bestStart=null
const memo=new Map()
function longest(n,stack){
  if(memo.has(n)) return memo.get(n)
  if(stack.has(n)) return []
  stack.add(n)
  let bestSub=[]
  for(const d of (out.get(n)??[])){
    const sub=longest(d,stack)
    if(sub.length>bestSub.length) bestSub=sub
  }
  stack.delete(n)
  const res=[n,...bestSub]
  memo.set(n,res)
  return res
}
for(const n of out.keys()){ const c=longest(n,new Set()); if(c.length>best.length){best=c;bestStart=n} }
const name=(id)=>id.split(":").slice(1,3).join(":")
console.log('LONGEST DEPENDENCY CHAIN:',best.length,'components')
console.log('  start:',name(bestStart))
for(const id of best.slice(0,12)) console.log('   ->',name(id))
console.log('  files involved:',[...new Set(best.map(id=>id.split(":")[1]))].slice(0,10))
db.close()
