// THE 666's SHAPE, FOUR ARMS, ON A CONSTRUCTED FIXTURE — the planted values come from the SPEC
// (src/ast/types.ts: a local-binding spelling joins its scope chain with U+0000; member-owner-
// resolution.ts: an ancestor walk starts from `metadata.superTypes`), NOT from analyzer output.
//
// The edge is the shape the 666 carry: a BARE member call (`handler()`), owner-carrying
// (`bindReason: owner-member`), whose declaration lives on the BASE class. Rule 3 refuses a
// QUALIFIED target, so a `this.m()` only ever exercises the direct arm — that is why the first
// fixture read "no movement in either arm" and was not evidence about heritage at all.
//
// ARMS (all over the same edges, same rule = the gate's own ownerChannelVerdict):
//   A as shipped          — class carries superTypes=[] (what the analyzer publishes today)
//   B planted STRIPPED    — base = the base NAME (the separator removed before it is stored)
//   C planted RAW         — base = the base spelled `Scope\0Name` (the separator survives)
//   D planted CONTROL     — base = a name that names nothing; MUST move 0 edges
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const SEP = "\u0000"
const CASES: Array<[string, string]> = [
  ["file-scope-base", `class Base { handler(){ return 1 } }\nclass D extends Base { n(){ return handler() } }`],
  ["function-scope-base", `function outer(){\n  class Base { handler(){ return 1 } }\n  class D extends Base { n(){ return handler() } }\n}\n`],
]
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()

for (const [label, src] of CASES) {
  const abs = `/tmp/harms-${label}.js`
  const res: any = a.analyze(parser.parse(src).rootNode, src, abs, undefined)
  const syms = (res.symbols ?? []) as any[]
  const rels = (res.relationships ?? []) as any[]
  const ext = rels.filter(r => r.type === "extends")
  console.log(`\n## ${label}`)
  for (const r of ext) console.log(`  extends edge: ${r.source} -> ${JSON.stringify(String(r.target))} hasSep=${String(r.target).includes(SEP)}`)
  const clsWithSuper = syms.filter(s => s.kind === "class").map(s => `${s.name}:superTypes=${JSON.stringify(s.metadata?.superTypes ?? null)}`)
  console.log(`  analyzer publishes: ${clsWithSuper.join("  ")}`)
  // the owner-carrying edge under test: the bare call named after the BASE's method
  const baseMethod = syms.find(s => s.kind === "method" && s.name === "handler")
  const derivedOwner = syms.find(s => s.kind === "method" && s.name === "n")
  if (!baseMethod || !derivedOwner) { console.log("  FIXTURE BROKEN — no handler/n methods emitted"); continue }
  const edge = { type: "calls", target: "handler", owner: String(derivedOwner.ownerName ?? derivedOwner.scope ?? ""), srcFile: abs, line: derivedOwner.range.startLine }
  console.log(`  edge under test: calls "handler" owner=${JSON.stringify(edge.owner)}  (base method declared on ${JSON.stringify(String(baseMethod.ownerName ?? baseMethod.scope ?? ""))})`)
  const baseNameOf = (raw: string) => raw.split(SEP).pop()!
  for (const [arm, mk] of [
    ["A_asShipped",   () => [] as string[]],
    ["B_plantedStripped", () => ext.map(r => baseNameOf(String(r.target)))],
    ["C_plantedRaw",  () => ext.map(r => String(r.target))],
    ["D_control",     () => ["__NO_SUCH_BASE__"]],
  ] as const) {
    const recs = syms.map((s: any) => {
      const isDerived = s.kind === "class" && ext.some(r => String(r.source) === s.name)
      return { file: abs, name: s.name, kind: s.kind, line: s.range?.startLine ?? 0, endLine: s.range?.endLine ?? 0,
        ownerName: s.ownerName ?? s.scope ?? null, superTypes: isDerived ? (mk() as string[]) : [] }
    })
    const v = ownerChannelVerdict(buildOwnerProjectPools(recs), edge)
    console.log(`  ARM ${arm.padEnd(20)} -> ${v.outcome.padEnd(9)} (${v.reason})`)
  }
}
