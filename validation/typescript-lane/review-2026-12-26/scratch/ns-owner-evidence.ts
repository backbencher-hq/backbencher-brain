import { run } from "./probe"
const { res } = await run(`namespace N { export function f() {} }\nN.f()`)
console.log(res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.owner?` {o=${r.metadata.owner} ev=${r.metadata.ownerEvidence}}`:""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
