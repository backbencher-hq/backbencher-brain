/**
 * SCALA — IS `decorates 0` A REAL ABSENCE OR A MISSING EMITTER?
 *
 * The brief asks this per type, and it is the question that finds work. Scala's grammar has an
 * `annotation` node type (validation/m14/measurements/scala-grammar-inventory.json, 189 named of 455),
 * the analyzer's `collectAnnotations` already reads them onto `symbol.decorators`, and the instrument
 * reports `decorates: 0 edges`. So the DATA is present and the EDGE is absent — that is the definition
 * of a missing emitter rather than a language with no decorator concept.
 *
 * THE FLEET VOCABULARY says a `decorates` is: source = the DECORATED DECLARATION, target = the
 * DECORATOR's name (types.ts, corrected 2026-10-21 against three agreeing sources). Python and
 * javascript both emit it that way; scala publishing 0 while carrying the decorators is the gap.
 *
 * This script measures the SIZE of that gap before anything is implemented: over a bounded population,
 * how many declarations carry at least one annotation, and how many distinct decorator names they name.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const REPO = process.argv[2] ?? "/home/ishaq2321/bb_tests/repositories/cats-effect"
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))
function walk(d: string, out: string[] = []): string[] {
  let e: string[]; try { e = readdirSync(d) } catch { return out }
  e.sort()
  for (const x of e) {
    if (x === ".git" || x === "target" || x === "node_modules") continue
    const p = join(d, x); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (/\.(scala|sc)$/.test(x)) out.push(p)
  }
  return out
}
const byName = new Map<string, number>()
let withAnn = 0, totalDecls = 0
const perKind = new Map<string, number>()
for (const f of walk(REPO)) {
  const content = readFileSync(f, "utf8")
  try {
    const { tree } = await ASTEngine.parseTree(f, content)
    const a: any = new RealScalaAnalyzer()
    for (const s of a.analyze(tree.rootNode, content, f).symbols ?? []) {
      totalDecls++
      const dec: string[] = s.decorators ?? []
      if (dec.length === 0) continue
      withAnn++
      perKind.set(String(s.kind), (perKind.get(String(s.kind)) ?? 0) + 1)
      for (const d of dec) byName.set(d, (byName.get(d) ?? 0) + 1)
    }
  } catch { continue }
}
console.log(`declarations: ${totalDecls} · carrying >=1 annotation: ${withAnn}`)
console.log(`=> a decorates emitter would publish ${withAnn} edges on this repo`)
console.log("\nby declaration kind:")
for (const [k, c] of [...perKind.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(c).padStart(5)}  ${k}`)
console.log("\ntop decorator names:")
for (const [n, c] of [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${String(c).padStart(5)}  ${n}`)
