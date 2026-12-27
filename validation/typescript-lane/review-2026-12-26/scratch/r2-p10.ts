import { run } from "./probe"
for (const [n, s, p] of [
  ["nsCall", `namespace N { export function f() {} }\nN.f()`, "probe.ts"],
  ["nsTwo", `namespace A { export function f() {} }\nnamespace B { export function f() {} }\nA.f()`, "probe.ts"],
  ["nsLocal", `namespace N { export function f() {} }\nfunction g(){ N.f() }`, "probe.ts"],
  ["jsxQualified", `function App(){ return <UI.Button /> }\nconst UI = { Button: () => null }`, "probe.tsx"],
  ["jsxQualifiedNs", `namespace UI { export function Button(){} }\nfunction App(){ return <UI.Button /> }`, "probe.tsx"],
  ["jsxPlain", `function App(){ return <Button /> }\nfunction Button(){ return null }`, "probe.tsx"],
] as Array<[string,string,string]>) {
  const { res } = await run(s, p)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), (r.metadata as any)?.owner ? "{o="+(r.metadata as any).owner+"/"+(r.metadata as any).ownerEvidence+"}" : "", (r.metadata as any)?.typescriptUnresolvedReceiver ? "[UR]" : "", (r.metadata as any)?.isJsxComponent ? "[JSX]" : "")
}
