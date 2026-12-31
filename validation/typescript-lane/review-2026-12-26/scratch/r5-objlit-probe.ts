import { run } from "./probe"
const src = `export function useNamespace(ns: string) {
  return { is: (x: string) => x, b: () => ns }
}
export function useIt() {
  const n = useNamespace('x')
  return n.is('a') && n.b()
}
`
const { res } = await run(src, "t.ts")
console.log("SYMBOLS:", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}${s.metadata?.ownerName?`(owner ${s.metadata.ownerName})`:''}`).join(", "))
for (const r of res.relationships as any[]) if (r.type==="calls"||r.type==="contains") console.log(r.type, r.source,"->",r.target, JSON.stringify(r.metadata??{}).slice(0,110))
