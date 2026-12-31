// Review probe (2026-12-30), part 2:
//  (1) module-level JSX: `renders` has a `(file)` actor fallback, `instantiates` requires
//      `currentSymbol` — so the same element loses its instantiates row at module level.
//  (2) `instantiates` (JSX) is deduped by `${source}:${LEAF}:jsx`, so `<Foo.Bar/>` and `<Bar/>`
//      collapse to one row that carries the FIRST site's line.
//  (3) `class X extends Mixin(Base)` emits BOTH `extends` and `mixes_in` (the doc's claim 4).
import { run } from "./probe"

const tsx = `
import { Foo } from "./foo"
const Bar = () => null
const Foo = () => null

export const ModuleLevel = (<Bar/>)

export function App() {
  return (<div>
    <Foo.Bar/>
    <Bar/>
  </div>)
}
`
const a = await run(tsx, "app.tsx")
const pick = (res: any) =>
  (res.relationships as any[]).filter(
    (r) =>
      r.type === "renders" ||
      (r.type === "instantiates" && r.metadata?.isJsxComponent),
  )
console.log("== JSX ==")
for (const r of pick(a.res)) {
  console.log(
    r.type.padEnd(13),
    String(r.source).padEnd(14),
    "->",
    String(r.target).padEnd(10),
    "line",
    r.line_number,
    JSON.stringify(r.metadata ?? {}),
  )
}

const mixin = `
declare function Mixin<T>(b: T): T
class Base {}
class X extends Mixin(Base) {}
`
const b = await run(mixin, "mixin.ts")
console.log("\n== mixin heritage ==")
for (const r of (b.res.relationships as any[]).filter((r) =>
  ["extends", "mixes_in"].includes(r.type),
)) {
  console.log(
    r.type.padEnd(10),
    String(r.source).padEnd(6),
    "->",
    String(r.target).padEnd(10),
    "line",
    r.line_number,
    "conf",
    r.confidence,
    JSON.stringify(r.metadata ?? {}),
  )
}
