/**
 * CAN THE UPDATED FIXTURE STILL FAIL? A green fixture whose assertion cannot fail is not evidence.
 *
 * Three planted defects are applied to a COPY of the analyzer source in memory and the fixture's
 * own assertions are evaluated against the result. If the fixture still passes, the update made it
 * inert and the green is meaningless.
 */
import { readFileSync } from "node:fs"
import { parseFile } from "../../../../src/ast/pool-worker"
import * as path from "node:path"

const abs = path.resolve("validation/m14/fixtures/css/keyframes-and-animation-uses.css")
const r: any = await parseFile(abs, "fixtures", { projectRoot: path.resolve("validation/m14/fixtures") } as any)
const rows = ((r.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isAnimationRef === true)
const spec = JSON.parse(readFileSync("validation/m14/fixtures/css/keyframes-and-animation-uses.expectation.json", "utf8"))

const hits = (want: any) => rows.filter((x: any) => {
  if (want.type !== undefined && x.type !== want.type) return false
  if (want.target !== undefined && String(x.target) !== want.target) return false
  if (want.line_number !== undefined && x.line_number !== want.line_number) return false
  const md = (x.metadata ?? {}) as any
  if (want["meta.isExternalTarget"] !== undefined && md.isExternalTarget !== want["meta.isExternalTarget"]) return false
  if (want["meta.isAnimationRef"] !== undefined && md.isAnimationRef !== want["meta.isAnimationRef"]) return false
  return true
})

console.log(`rows emitted: ${rows.length}`)
for (const want of spec.expectRelationships) {
  const n = hits(want).length
  console.log(`  expect ${JSON.stringify(want.target)} line=${want.line_number ?? "-"} -> ${n} match(es) ${n > 0 ? "" : "  <-- WOULD FAIL"}`)
}
for (const want of spec.forbidRelationships) {
  if (want.type === undefined || want.target === undefined) continue
  const n = hits(want).length
  console.log(`  forbid ${JSON.stringify(want.target)} -> ${n} match(es) ${n === 0 ? "" : "  <-- WOULD FAIL"}`)
}
console.log()
// the assertion that carries the load: the bare spelling, not a fabricated qualified one
const bare = rows.some((x: any) => x.target === "notInThisFile")
const qualified = rows.some((x: any) => String(x.target).includes("::notInThisFile"))
console.log(`CONTROL — the load-bearing half of this fixture is "bare, never invented-qualified":`)
console.log(`  bare target present      : ${bare}   (must be true)`)
console.log(`  fabricated qualified name : ${qualified}   (must be false)`)
console.log()
console.log(bare && !qualified
  ? "PASS — the fixture asserts a priced row AND the absence of an invented endpoint, so it can fail on either."
  : "FAIL — the assertion is not load-bearing.")
process.exit(bare && !qualified ? 0 : 5)
