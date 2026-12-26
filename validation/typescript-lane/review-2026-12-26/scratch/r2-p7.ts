import { run } from "./probe"
for (const [n, s, path] of [
  ["jsxNested", `function App(){ return <UI.Button /> }\nconst UI = { Button: () => null }`, "probe.tsx"],
  ["jsxNestedNs", `namespace UI { export function Button(){} }\nfunction App(){ return <UI.Button /> }`, "probe.tsx"],
  ["optCallProp", `class A { m(){} }\nfunction f(a: A){ a.m?.() }`, "probe.ts"],
  ["optCallIdent", `interface F { (): void }\nfunction f(g: F){ g?.() }`, "probe.ts"],
  ["optChainParam", `class A { m(){} }\nfunction f(a?: A){ a?.m() }`, "probe.ts"],
  ["optSubscript", `class A { m(){} }\nfunction f(a?: A){ a?.["m"]() }`, "probe.ts"],
] as Array<[string,string,string]>) {
  const { res } = await run(s, path)
  console.log("=== " + n)
  console.log("  RELS:", res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${r.metadata?.owner?"{o="+r.metadata.owner+"/"+r.metadata.ownerEvidence+"}":""}${r.metadata?.typescriptUnresolvedReceiver?"[UR]":""}`).join(" | "))
}
