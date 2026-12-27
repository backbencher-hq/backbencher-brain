import { run } from "./probe"
const { res } = await run(`interface I { m(): void }\nconst C = class implements I { m(){} }`)
console.log(res.symbols.map((s:any)=>`${s.kind}:${s.name} ownerName=${s.ownerName} ownerKind=${s.ownerKind}`).join("\n"))
