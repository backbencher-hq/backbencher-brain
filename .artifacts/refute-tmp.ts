import { getParser } from "../../src/ast/engine"
const KINDS = ["calls","imports","extends","implements","uses","references","contains","instantiates","overrides","exports","decorates","renders","mixes_in","part_of"]
const CAND: Record<string,string[]> = {
  decorates:["decorator","annotation","attribute","modifier","attribute_item","meta"],
  renders:["jsx","template","element","html","fragment","template_string"],
  mixes_in:["mixin","include","include_directive","trait","with"],
  part_of:["include","include_directive","module","package","source_file"],
}
const lang = process.argv[2]
const p:any = getParser(lang as any)
const L = p?.language
if(!L){ console.log("NO PARSER"); process.exit(1) }
const names:string[]=[]
for(let i=0;i<(L.nodeTypeCount||0);i++){ const t=L.nodeTypeForId?.(i); if(typeof t==="string") names.push(t) }
console.log(`${lang}: nodeTypeCount=${L.nodeTypeCount} distinct=${new Set(names).size}`)
for(const k of Object.keys(CAND)){
  const hits = names.filter((n:string)=>CAND[k].some(c=>n.toLowerCase().includes(c)))
  console.log(`  ${k}: ${hits.length? hits.slice(0,5).join(", ") : "NO CANDIDATE"}`)
}
