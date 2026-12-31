// NEGATIVE CONTROL (2026-12-30): run the NEW fixture against the PRE-FIX analyzer taken from
// `git show HEAD:src/ast/real-typescript-analyzer.ts`. If the fixture's assertions still pass on
// that build, the fixture proves nothing. Mirrors script/m14/ts-fixture-probe.ts's matching rule.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RealTypeScriptAnalyzer as HeadAnalyzer } from "../../../../src/ast/tmp-head-ts-analyzer"

const ROOT = process.cwd()
const FIXTURES = path.join(ROOT, "validation", "m14", "fixtures", "typescript")
const base = "tsx-jsx-component"

function matches(rel: any, want: any): boolean {
  if (want.type !== undefined && String(rel.type) !== String(want.type)) return false
  if (want.from !== undefined && String(rel.source ?? "") !== String(want.from)) return false
  if (want.target !== undefined && String(rel.target ?? "") !== String(want.target)) return false
  if (want.line_number !== undefined) {
    const actual = Number(rel.line_number ?? rel.metadata?.line ?? 0) || null
    if (actual !== Number(want.line_number)) return false
  }
  const md = rel.metadata ?? {}
  for (const k of Object.keys(want)) {
    if (!k.startsWith("meta.")) continue
    if (md[k.slice(5)] !== want[k]) return false
  }
  return true
}

const content = fs.readFileSync(path.join(FIXTURES, `${base}.tsx`), "utf8")
const exp = JSON.parse(fs.readFileSync(path.join(FIXTURES, `${base}.expectation.json`), "utf8"))
const parser = await ASTEngine.getParser("tsx" as any)
const tree = parser.parse(content)!
const res: any = new HeadAnalyzer().analyze(tree.rootNode, content, `${base}.tsx`)
const rels: any[] = res.relationships

let failures = 0
const rows: string[] = []
for (const want of exp.expectRelationships) {
  const ok = rels.some((r) => matches(r, want))
  if (!ok) failures++
  rows.push(`${ok ? "ok  " : "FAIL"} expect  ${want.type} ${want.from}->${want.target}${want.line_number ? "@" + want.line_number : ""}`)
}
for (const want of exp.forbidRelationships) {
  const ok = !rels.some((r) => matches(r, want))
  if (!ok) failures++
  rows.push(`${ok ? "ok  " : "FAIL"} forbid  ${want.type} ${want.from ?? "*"}->${want.target ?? "*"}`)
}
for (const want of exp.expectExactly) {
  const n = rels.filter((r) => matches(r, want)).length
  const ok = n === want.count
  if (!ok) failures++
  rows.push(`${ok ? "ok  " : "FAIL"} exactly ${want.count} ${want.type} ${want.from}->${want.target} (actual ${n})`)
}

console.log(rows.join("\n"))
console.log(`\nPRE-FIX BUILD: ${failures} of ${rows.length} assertions FAIL`)
console.log(failures > 0 ? "CONTROL FIRED — the fixture catches the old behaviour." : "CONTROL DID NOT FIRE — the fixture proves nothing.")
process.exit(failures > 0 ? 0 : 1)
