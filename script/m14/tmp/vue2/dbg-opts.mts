import { readFileSync } from "node:fs"
const file = process.argv[2]
const content = readFileSync(file, "utf8")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
const t = trees[0]
const dc = (node:any, type:string) => { for (let i=0;i<node.namedChildCount;i++){const c=node.namedChild(i); if(c&&c.type===type) return c} return null }
const dcAll = (node:any, type:string) => { const o=[]; for (let i=0;i<node.namedChildCount;i++){const c=node.namedChild(i); if(c&&c.type===type) o.push(c)} return o }
// walk for export_statement
const stack:any[]=[t]; const found:any[]=[]
while(stack.length){const n=stack.pop()!; if(n.type==="export_statement") found.push(n); for(let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) stack.push(c)}}
console.log("export_statement count", found.length)
for (const x of found) {
  console.log("  child types:", x.namedChildren.map((c:any)=>c.type).join(","))
  const obj = dc(x,"object")
  console.log("  directChild object:", !!obj)
  if (obj) console.log("  pairs:", dcAll(obj,"pair").map((p:any)=>{const k=dc(p,"property_identifier"); return k?k.text:"?"}).join(","))
}
