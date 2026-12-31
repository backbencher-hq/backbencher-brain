// Review probe (2026-12-30): the JSX component-capitalization rule is written TWICE in
// real-typescript-analyzer.ts and the two spellings disagree.
//   A) calls pass  `renders`      : first char of the FULL written tag, no length test   (line ~10847)
//   B) uses pass   `instantiates` : leaf after the last ".", requires leaf.length > 1,
//                                   and `name[0] === name[0].toUpperCase()` is TRUE for
//                                   non-letters such as "_" or "$"                     (line ~11150)
// This probe prints both kinds for the same elements so the disagreement is measured, not argued.
import { run } from "./probe"

const tsx = `
import { Ns } from "./ns"
export function App() {
  return (<div>
    <A/>
    <Foo/>
    <Foo.Bar/>
    <Ns.chart/>
    <Foo._x/>
    <Foo.$y/>
  </div>)
}
export const A = () => null
export const Foo = () => null
export const Bar = () => null
export const chart = () => null
export const _x = () => null
export const $y = () => null
`

const { res } = await run(tsx, "app.tsx")
const rows = (res.relationships as any[]).filter(
  (r) => r.type === "renders" || (r.type === "instantiates" && r.metadata?.isJsxComponent),
)
console.log("kind          source   -> target      line   metadata")
for (const r of rows) {
  console.log(
    r.type.padEnd(13),
    String(r.source).padEnd(8),
    "->",
    String(r.target).padEnd(12),
    String(r.line_number ?? "-").padEnd(6),
    JSON.stringify(r.metadata ?? {}),
  )
}
const renders = new Set(rows.filter((r) => r.type === "renders").map((r) => r.metadata?.jsxElement))
const insts = new Set(rows.filter((r) => r.type === "instantiates").map((r) => r.metadata?.jsxTag))
console.log("\nrenders tags     :", [...renders].sort().join(", "))
console.log("instantiates tags:", [...insts].sort().join(", "))
