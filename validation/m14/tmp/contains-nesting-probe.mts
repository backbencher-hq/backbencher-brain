#!/usr/bin/env bun
/**
 * ITEM 4 — `part_of` is RULED at 0. `contains` on <html>/<head>/<body> nesting is the nearest
 * construct. Confirm the nesting structure the ruling rests on is what the analyzer actually emits,
 * at the current population, WITH a control that fails if the construct is absent.
 */
import { ASTEngine } from "../../../src/ast/engine"
const doc = `<!DOCTYPE html>
<html><head><title>T</title></head><body><div id="main"><p id="p">x</p></div></body></html>`
const r: any = await ASTEngine.parseFile("/corpus/Proj/x.html", doc, { projectRoot: "/corpus/Proj" } as any)
const syms = (r.symbols ?? []).map((s: any) => ({ n: s.name, o: s.ownerName }))
const contains = (r.relationships ?? []).filter((e: any) => e.type === "contains").map((e: any) => `${e.source}->${e.target}`)
console.log("symbols (name, ownerName):", JSON.stringify(syms))
console.log("contains edges:", contains.join(" ") || "(none)")
console.log("\n=== assertions (each can fail)")
const checks: Array<[string, boolean]> = [
  ["an ADDRESSABLE child is contained by its addressable ancestor", contains.some((e: string) => e.includes("main") && e.includes("p"))],
  ["an ANONYMOUS structural element (<html>/<head>/<body>) does NOT become a symbol", !syms.some((s: any) => ["html","head","body"].includes(s.n))],
  ["no part_of edge is emitted", !(r.relationships ?? []).some((e: any) => e.type === "part_of")],
  ["the document module is the root", syms.some((s: any) => s.n === "x")],
]
let fired = 0
for (const [n, ok] of checks) { console.log(`  ${ok ? "✓" : "✗"} ${n}`); fired += ok ? 1 : 0 }
console.log(`\n  ${fired}/${checks.length}`)
