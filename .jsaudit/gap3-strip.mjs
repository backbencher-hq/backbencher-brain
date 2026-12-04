// IS THE MISSING SEPARATOR STRIP THE CAUSE? Plant the strip in a COPY of the gate's model and
// re-run the SAME fixture. If the row returns to `inherited`, the cause is that one line.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"
import { readFileSync, writeFileSync } from "node:fs"

// A COPY of the gate's model with ONE change: `parentByKey` strips the binding separator, exactly as
// src/ast/member-owner-resolution.ts:352 already does in PRODUCTION. Nothing else differs.
const src = readFileSync("script/m14/owner-channel.ts", "utf8")
const patched = src.replace(
  'const leafAfterBackslash = (s: string): string => (s.includes("\\\\") ? s.slice(s.lastIndexOf("\\\\") + 1) : s)',
  'const leafAfterBackslash = (s: string): string => { const t = s.includes("\\u0000") ? s.slice(s.lastIndexOf("\\u0000") + 1) : s; return t.includes("\\\\") ? t.slice(t.lastIndexOf("\\\\") + 1) : t }',
)
if (patched === src) { console.log("PLANT FAILED — the line was not found, so this arm proves nothing"); process.exit(2) }
writeFileSync(".jsaudit/owner-channel-stripped.ts", patched)
const STRIPPED = await import("./owner-channel-stripped.ts")

const parser = await getParser("javascript")
const HEAD = new RealJavaScriptAnalyzer()
const toRec = (s, file) => ({ file, name: String(s.name), kind: String(s.kind),
  line: s.range?.startLine ?? 0, endLine: s.range?.endLine ?? 0,
  ownerName: s.ownerName ?? s.scope ?? null,
  superTypes: Array.isArray(s?.metadata?.superTypes) ? s.metadata.superTypes : [] })
const FIX = `
function make() {
  class Base { foo() { return 1 } }
  class Child extends Base { run() { this.foo() } }
  return Child
}
module.exports = { make }
`
const tree = parser.parse(FIX)
const res = HEAD.analyze(tree.rootNode, FIX, "/fx/bound.js", undefined)
const recs = (res.symbols ?? []).map((s) => toRec(s, "/fx/bound.js"))
const edge = (res.relationships ?? []).filter((r) => r.type === "calls" && r.metadata?.owner)
  .map((r) => ({ type: "calls", target: String(r.target), owner: String(r.metadata.owner), srcFile: "/fx/bound.js", line: r.metadata?.line ?? null }))[0]
const asShipped = ownerChannelVerdict(buildOwnerProjectPools(recs), edge)
const withStrip = STRIPPED.ownerChannelVerdict(STRIPPED.buildOwnerProjectPools(recs), edge)
console.log("analyzer publishes:", JSON.stringify(recs.filter(r=>r.kind==="class").map(r=>r.superTypes)))
console.log("gate model AS SHIPPED :", `${asShipped.outcome}/${asShipped.reason}`)
console.log("gate model WITH STRIP :", `${withStrip.outcome}/${withStrip.reason}`)
const fired = asShipped.reason !== withStrip.reason
console.log("\nCONTROL:", fired ? "FIRED — the strip moves the row" : "DID NOT FIRE")
if (!fired) { console.log("REFUTED — the separator strip is NOT the cause."); process.exit(1) }
console.log("ATTRIBUTED — the gate's owner-channel model lacks the BINDING_SEP strip production has.")
