import { run } from "./probe"
// Does the calls truth (differential) attribute a call inside a private method to the method or the class?
const { res } = await run(`class A { #step() { target() } }\nfunction target(){}`)
console.log("analyzer calls:", res.relationships.filter((r:any)=>r.type==="calls").map((r:any)=>`${r.source}->${r.target}`))
