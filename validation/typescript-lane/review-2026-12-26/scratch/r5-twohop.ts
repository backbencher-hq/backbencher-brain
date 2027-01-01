import { run } from "./probe"
const cases: Array<[string,string]> = [
  ["class-member-chain", `class Color { get() { return '' } }
class Props { color: Color = new Color() }
export function f(props: Props) { return props.color.get() }`],
  ["prop-typed-obj", `class Color { get() { return '' } }
interface Props { color: Color }
export function f(props: Props) { return props.color.get() }`],
  ["local-typed-chain", `class Color { get() { return '' } }
export function f() { const c: Color = new Color(); return c.get() }`],
]
for (const [n, src] of cases) {
  const { res } = await run(src, "t.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[]).filter(r=>r.type==="calls")) console.log("  ", r.source,"->",r.target, JSON.stringify(r.metadata??{}).slice(0,110))
}
