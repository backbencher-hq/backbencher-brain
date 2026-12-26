import { ASTEngine } from "../../../../src/ast/engine"
const src = `function a(){}\nfunction b(){ a(); a(); }\n`
const r = await ASTEngine.parseFile("probe.tsx", src)
console.log(r.language, r.relationships.filter((x:any)=>x.type==="calls").map((x:any)=>({target:x.target, site:x.metadata?.callSiteStartIndex, key:x.metadata?.callSiteStartIndex!==undefined})))
