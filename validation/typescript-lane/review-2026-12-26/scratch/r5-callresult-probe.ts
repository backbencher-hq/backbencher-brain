import { run } from "./probe"
const cases: Array<[string,string]> = [
  ["annotated-return", `interface NS { is(x: string): boolean; b(): string }
export function useNS(): NS { return { is: (x) => true, b: () => '' } }
export function f() { const ns = useNS(); return ns.b() }`],
  ["inferred-return-object", `export function useNS() { return { is: (x: string) => true, b: () => '' } }
export function f() { const ns = useNS(); return ns.b() }`],
  ["fn-returns-class", `class NS { b() { return '' } }
export function useNS(): NS { return new NS() }
export function f() { const ns = useNS(); return ns.b() }`],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "t.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[]).filter(r=>r.type==="calls")) console.log("  ", r.source,"->",r.target, JSON.stringify(r.metadata??{}).slice(0,100))
}
