import { run } from "./probe"
for (const [n, src] of [
  ["iface-prop", `interface Props { filterMethod: (v: string) => void; title: string }\nexport function f(p: Props) { return p.filterMethod('x') }`],
  ["iface-method-type", `interface Props { filterMethod(v: string): void }\nexport function f(p: Props) { return p.filterMethod('x') }`],
  ["class-prop", `class Props { filterMethod(v: string) {} }\nexport function f(p: Props) { return p.filterMethod('x') }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "t.ts")
  console.log("==", n)
  console.log("   symbols:", (res.symbols as any[]).map(s=>`${s.kind}:${s.name}${s.metadata?.ownerName?`(ow ${s.metadata.ownerName})`:''}`).join(", "))
  console.log("   calls:", (res.relationships as any[]).filter(r=>r.type==="calls").map(r=>`${r.source}->${r.target} ${JSON.stringify(r.metadata??{}).slice(0,90)}`).join(" | ") || "-")
}
