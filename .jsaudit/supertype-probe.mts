// EXECUTION probe, not a read: what does the JS analyzer PUBLISH on a class symbol that extends?
// The store's `brain_symbol.super_types` is copied from `metadata.superTypes` (pool-worker allowlist),
// and `member-owner-resolution.ts` walks that column for the ancestor frontier. If the analyzer emits
// an `extends` EDGE but no `metadata.superTypes`, the column is NULL and the walk cannot start.
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"

const SRC = `
class Base { queueTask() { return 1 } }
class Derived extends Base { run() { return this.queueTask() } }
class Qualified extends Lib.Base { go() { return this.process() } }
`
const parser = await getParser("javascript")
const a = new RealJavaScriptAnalyzer()
const res: any = a.analyze(parser.parse(SRC).rootNode, SRC, "/tmp/probe-supertype.js", undefined)
for (const s of res.symbols ?? []) {
  console.log(`SYMBOL ${s.kind.padEnd(10)} ${s.name.padEnd(12)} superTypes=${JSON.stringify((s.metadata as any)?.superTypes ?? null)}`)
}
for (const r of res.relationships ?? []) {
  if (r.type === "extends" || r.type === "mixes_in")
    console.log(`EDGE   ${r.type.padEnd(10)} ${r.source} -> ${JSON.stringify(r.target)}  meta=${JSON.stringify(r.metadata ?? null)}`)
}
