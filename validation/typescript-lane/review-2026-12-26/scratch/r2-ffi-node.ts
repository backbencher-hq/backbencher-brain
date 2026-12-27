import { run } from "./probe"
const { res } = await run(`const native = require('./native.node')\nimport { add } from './native'\nexport function f(a: number, b: number) { return add(a, b) }`)
console.log(res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
console.log(res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target} ${JSON.stringify(r.metadata)}`).join("\n"))
