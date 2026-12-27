import { run } from "./probe"
for (const [n, s] of [
  ["fnTP", `interface HasId { id: number }\nfunction put<T extends HasId>(t: T){ return t.id }`],
  ["classTP", `interface HasId { id: number }\nclass Store<T extends HasId> { put(t: T){ return t.id } }`],
  ["unconstrainedTP", `interface I { m(): void }\nfunction f<T>(t: T){ t.m() }`],
  ["ifaceTP", `interface Box<T> { get(t: T): void }`],
  ["classMethodTP", `interface W { go(): void }\nclass C { run<T extends W>(w: T){ w.go() } }`],
  ["annotatedFieldTP", `interface W { go(): void }\nclass C<T extends W> { w!: T; run(){ this.w.go() } }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, res.relationships.filter((r:any)=>r.type==="calls"||r.type==="uses").map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
