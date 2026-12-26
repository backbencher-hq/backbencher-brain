import { run } from "./probe"
for (const [n, s] of [
  ["ns-call", `namespace N { export function f() {} }\nN.f()`],
  ["ns-two", `namespace A { export function f() {} }\nnamespace B { export function f() {} }\nA.f()`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log(n, res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}${(r.metadata as any)?.typescriptUnresolvedReceiver?"[UR]":""}${(r.metadata as any)?.owner?"{o="+(r.metadata as any).owner+"}":""}`).join(" | "))
}
