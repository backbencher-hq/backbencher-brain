import { getParser } from "../src/ast/engine.js"
const CAND: Record<string,string[]> = {
  decorates:["decorator","annotation","attribute","modifier","meta"],
  renders:["jsx","template","element","html","fragment"],
  mixes_in:["mixin","include","trait","with"],
  part_of:["include","module","package","source_file","namespace"],
}
for(const lang of ["typescript","javascript","java","c"]){
  const parser:any = await getParser(lang as any)
  const L=parser?.language
  if(!L||typeof L.nodeTypeCount!=="number"){ console.log(`${lang}: NO VOCAB`); continue }
  const names:string[]=[]
  for(let i=0;i<L.nodeTypeCount;i++){ const t=L.nodeTypeForId?.(i); if(typeof t==="string") names.push(t) }
  console.log(`\n${lang}: nodeTypeCount=${L.nodeTypeCount} distinct=${new Set(names).size}`)
  for(const k of Object.keys(CAND)){
    const hits=[...new Set(names.filter(n=>CAND[k].some(c=>n.toLowerCase().includes(c))))]
    console.log(`  ${k.padEnd(10)} ${hits.length? hits.slice(0,4).join(", ") : "NO CANDIDATE -> notExpressible SURVIVES"}`)
  }
}
