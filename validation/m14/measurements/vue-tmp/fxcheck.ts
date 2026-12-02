import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base = "/home/ishaq2321/mcp/backbencher-brain/validation/m14/fixtures/vue"
const r: any = await parseFile(base+"/builtin-pascal-spelling.vue", base)
const renders = (r.relationships ?? []).filter((x:any)=>x.type==="renders").map((x:any)=>x.target)
console.log("renders targets:", JSON.stringify(renders))
const BAD = ["Transition","TransitionGroup","KeepAlive","Teleport","Suspense","Component","Fragment"]
const violations = renders.filter((t:string)=>BAD.includes(t))
console.log("FABRICATED:", JSON.stringify(violations))
console.log("has RealChild (positive control):", renders.includes("RealChild"))
console.log(violations.length===0 && renders.includes("RealChild") ? "FIXTURE PASSES" : "FIXTURE FAILS")
