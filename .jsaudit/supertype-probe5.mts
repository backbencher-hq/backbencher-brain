// Is a FUNCTION-LOCAL class PUBLISHED as a symbol (the ancestor walk's only candidate)?
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const SRC = `function f(){ class Base { m(){} } class A extends Base { run(){ return this.m() } } }`
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const res: any = a.analyze(parser.parse(SRC).rootNode, SRC, "/tmp/p5.js", undefined)
for (const s of res.symbols ?? []) console.log(`SYM ${s.kind.padEnd(9)} ${s.name.padEnd(6)} scope=${JSON.stringify(s.scope)} owner=${JSON.stringify(s.ownerName??null)}`)
for (const r of res.relationships ?? []) if (r.type==="extends"||r.type==="calls"||r.type==="uses") console.log(`REL ${r.type.padEnd(8)} ${r.source} -> ${JSON.stringify(r.target)} meta=${JSON.stringify(r.metadata??null)}`)
