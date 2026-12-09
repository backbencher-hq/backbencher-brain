// Build a production-shaped fixture: many files, many symbols, a relationship
// table with the row-count shape that makes the unbounded scan expensive, and a
// known planted orphan set so a gate can assert WHICH findings come back.
//
// Shape on the reference index (SampleApp) that made bb_patterns cost 40-126 s:
//   5,710 files / 262,865 symbols / 980,916 relationships, 587,319 usage rows.
// The fixture reproduces the RATIO that matters — usage rows per reported
// symbol and distinct-target fan-in — at a size an indexer builds in seconds.
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs"
import path from "node:path"

const ROOT = process.argv[2]
const MODULES = Number(process.argv[3] ?? 220)
if (!ROOT) { console.error("usage: build-scale-fixture.mts <root> [modules]"); process.exit(1) }
if (existsSync(ROOT)) rmSync(ROOT, { recursive: true, force: true })
mkdirSync(path.join(ROOT, "src"), { recursive: true })

const names: string[] = []
for (let m = 0; m < MODULES; m++) {
  const file = `src/m${String(m).padStart(4, "0")}.ts`
  const parts: string[] = []
  parts.push(`import { ${Array.from({ length: 8 }, (_, k) => `dep${m}_${k}`).map((n) => n).join(", ")} } from "./m${String((m + MODULES - 1) % MODULES).padStart(4, "0")}"`)
  for (let k = 0; k < 8; k++) {
    // Each module: 8 exported functions, half of which call into the previous module.
    const fn = `dep${m}_${k}`
    names.push(fn)
    const body = k % 2 === 0
      ? `export function ${fn}(): number { return ${m} + ${k} }`
      : `export function ${fn}(): number { return dep${(m + MODULES - 1) % MODULES}_${k}() }`
    parts.push(body)
  }
  // Two functions per module that NOTHING calls: the planted orphan set.
  const a = `deadA_${m}`, b = `deadB_${m}`
  names.push(a, b)
  parts.push(`export function ${a}(): number { return 1 }`)
  parts.push(`export function ${b}(): number { return 2 }`)
  writeFileSync(path.join(ROOT, file), parts.join("\n") + "\n")
}
// A hub module that calls every live function, so the usage fan-in is deep.
const hub: string[] = []
hub.push(`import { ${Array.from({ length: 8 }, (_, k) => `dep0_${k}`).join(", ")} } from "./m0000"`)
hub.push("export function hubEntry(): number {")
hub.push("  let total = 0")
for (let k = 0; k < 8; k++) hub.push(`  total += dep0_${k}()`)
hub.push("  return total")
hub.push("}")
writeFileSync(path.join(ROOT, "src/hub.ts"), hub.join("\n") + "\n")
writeFileSync(path.join(ROOT, "package.json"), JSON.stringify({ name: "bb-patterns-scale-fixture", private: true }, null, 2))
console.log(`fixture written: ${MODULES} modules, ${names.length} symbols, root=${ROOT}`)
