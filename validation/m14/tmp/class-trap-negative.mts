#!/usr/bin/env bun
/**
 * THE CLASS TRAP'S NEGATIVE, BY EXECUTION — a custom element WITH a definition must resolve; one
 * WITHOUT must stay priced. If both behave identically the analyzer is not looking.
 */
import { ASTEngine } from "../../../src/ast/engine"

const WITH_DEF = `<!DOCTYPE html><html><body>
<my-element id="a"></my-element>
<script>customElements.define("my-element", class extends HTMLElement {})</script>
</body></html>`

const WITHOUT_DEF = `<!DOCTYPE html><html><body>
<my-element id="a"></my-element>
</body></html>`

const CLASS_ATTR = `<!DOCTYPE html><html><body>
<button class="btn btn-primary" id="go">Go</button>
</body></html>`

async function show(label: string, doc: string) {
  const r: any = await ASTEngine.parseFile("/corpus/Proj/x.html", doc, { projectRoot: "/corpus/Proj" } as any)
  const syms = (r.symbols ?? []).map((s: any) => s.name)
  const edges = (r.relationships ?? []).map((e: any) => `${e.type}:${e.target}`)
  const ce = (r.relationships ?? []).filter((e: any) => String(e.target).includes("my-element"))
  console.log(`\n=== ${label}`)
  console.log(`  symbols: ${syms.join(", ") || "(none)"}`)
  console.log(`  edges:   ${edges.join(" ") || "(none)"}`)
  console.log(`  edges naming my-element: ${ce.length}${ce.length ? " -> " + ce.map((e: any) => e.type + ":" + e.target).join(" ") : ""}`)
  return { syms, edges, ce }
}

const a = await show("custom element WITH a definition in the file", WITH_DEF)
const b = await show("custom element WITHOUT any definition", WITHOUT_DEF)
const c = await show("class=\"btn btn-primary\" (the NAME trap)", CLASS_ATTR)

console.log("\n=== THE ASSERTIONS (each can FAIL)")
const checks: Array<[string, boolean]> = [
  ["class attr produces NO symbol named btn/btn-primary", !c.syms.includes("btn") && !c.syms.includes("btn-primary")],
  ["class attr produces NO edge to btn/btn-primary", !c.edges.some((e: string) => e.includes("btn"))],
  ["an element with an id DOES produce a symbol (the positive control)", c.syms.includes("go")],
  ["WITH a definition: the tag is recognised as a custom element", a.ce.length > 0],
  ["WITHOUT a definition: the tag is STILL not an edge to a fabricated name", b.ce.every((e: any) => !String(e.target).startsWith("my-element") || e.type === "contains")],
]
let fired = 0
for (const [name, ok] of checks) { console.log(`  ${ok ? "✓" : "✗"} ${name}`); fired += ok ? 1 : 0 }
console.log(`\n  ${fired}/${checks.length} assertions hold`)
