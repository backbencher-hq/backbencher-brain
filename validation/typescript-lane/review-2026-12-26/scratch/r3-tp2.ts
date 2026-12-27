import { run } from "./probe"
for (const [n, s] of [
  ["localTP", `interface W { go(): void }\nfunction f<T extends W>(w: T){ w.go() }`],
  ["localDeclTP", `interface W { go(): void }\nfunction f<T extends W>(raw: T){ const w: T = raw; w.go() }`],
  ["unconstrainedLocal", `interface W { go(): void }\nfunction f<T>(w: T){ w.go() }`],
  ["noOwnerLeak", `interface HasId { id: number }\nfunction put<T extends HasId>(t: T){ return t.id }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls"||r.type==="uses").map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
