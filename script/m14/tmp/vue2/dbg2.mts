import { readFileSync } from "node:fs"
const file = process.argv[2]
const content = readFileSync(file, "utf8")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
const dc = (n:any,t:string)=>{for(let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c&&c.type===t)return c}return null}
const dcAll=(n:any,t:string)=>{const o=[];for(let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i);if(c&&c.type===t)o.push(c)}return o}
const t=trees[0]; const st:any[]=[t]; let exp:any=null
while(st.length){const n=st.pop()!; if(n.type==="export_statement"){exp=dc(n,"object");break} for(let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i);if(c)st.push(c)}}
for (const p of dcAll(exp,"pair")) {
  const k=dc(p,"property_identifier")?.text
  const v=dc(p,"object")
  console.log(`pair ${k}: value=${v?v.type:"none"} children=${v?v.namedChildren.map((c:any)=>c.type).join(","):"-"}`)
  if (v) console.log(`   direct pairs=${dcAll(v,"pair").length} method_defs=${dcAll(v,"method_definition").length}`)
}
for (const m of dcAll(exp,"method_definition")) console.log("method_definition:", dc(m,"property_identifier")?.text)
