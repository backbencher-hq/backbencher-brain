// THE SCRATCH FIXTURE — built from the SPEC, so the planted values are not harvested from output.
// SPEC: the published local-binding spelling joins its scope chain with U+0000. So a base declared
// inside a function is spelled with the separator and a file-scope base is not. Both shapes must
// resolve if the strip is at the join site, and ONLY the file-scope shape resolves without it.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
// expected: file-scope base resolves WITHOUT the fix; function-scope base resolves only WITH it.
const CASES: Array<[string,string,string]> = [
  ["file-scope-base", `class Base { m(){ return 1 } }\nclass D extends Base { n(){ return this.m() } }`, "resolves-both-arms"],
  ["function-scope-base", `function outer(){\n  class Base { m(){ return 1 } }\n  class D extends Base { n(){ return this.m() } }\n}\n`, "resolves-only-with-fix"],
  ["no-base-method", `class Base { }\nclass D extends Base { n(){ return this.m() } }`, "declines-both-arms"],
]
for (const [label, src, want] of CASES) {
  const abs = `/tmp/fix-${label}.js`
  const res: any = a.analyze(parser.parse(src).rootNode, src, abs, undefined)
  console.log(`\n## ${label}  (want: ${want})`)
  for (const r of res.relationships ?? []) console.log(`  edge ${String(r.type).padEnd(9)} ${String(r.source)} -> ${JSON.stringify(String(r.target))} hasSep=${String(r.target).includes("\u0000")} meta=${JSON.stringify(r.metadata??null)}`)
  for (const s of res.symbols ?? []) console.log(`  sym  ${String(s.kind).padEnd(9)} ${String(s.name).padEnd(10)} owner=${JSON.stringify((s as any).ownerName ?? (s as any).scope ?? null)} line=${s.range?.startLine}-${s.range?.endLine} superTypes=${JSON.stringify((s.metadata as any)?.superTypes ?? null)}`)
  // measure both arms THROUGH the gate's own rule
  const gathers = (raw: boolean) => {
    const h = new Map<string,string[]>()
    for (const r of res.relationships ?? []) if (r.type==="extends" && r.source) {
      const t = String(r.target); const base = raw ? t : t.split("\u0000").pop()!
      const l = h.get(String(r.source)); l ? l.push(base) : h.set(String(r.source), [base])
    }
    return (res.symbols ?? []).map((s:any)=>({file:abs,name:s.name,kind:s.kind,line:s.range?.startLine??0,endLine:s.range?.endLine??0,ownerName:s.ownerName??s.scope??null,superTypes:h.get(s.name)??[]}))
  }
  const edgesFor = (res.symbols??[]).map((s:any)=>({type:"calls",target:"this.m",owner:s.name,srcFile:abs,line:s.range?.startLine??0}))
  for (const [arm, raw] of [["stripped",false],["raw",true]] as const) {
    const pools = buildOwnerProjectPools(gathers(raw))
    for (const e of edgesFor) {
      const v = ownerChannelVerdict(pools, e)
      console.log(`  ARM ${arm.padEnd(9)} owner=${e.owner.padEnd(10)} this.m -> ${v.outcome} (${(v as any).reason})`)
    }
  }
}
