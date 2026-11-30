/**
 * WHAT AN `unset` SITE ACTUALLY NAMES — the measurement the BA-G1 ruling needs to be decided
 * rather than left as prose.
 *
 * The lane rules that `unset VAR` emits nothing, on the argument that no relationship type in the
 * ontology expresses UNBINDING. That argument is only complete if it says WHICH sites it costs and
 * whether the name is even nameable: `unset "$name"`, `unset -f fn`, `unset -- "$@"` and
 * `unset ARR[0]` are different constructs, and a ruling priced on the whole population while the
 * nameable half is zero is a ruling that has not looked.
 *
 * It also asks the SHAPE QUESTION the ruling rests on: is the unset operand spelled exactly like a
 * declaration this file publishes? If yes, the site names a real symbol and the ruling is about the
 * ontology; if no, the site names no symbol at all and the ruling is about the naming.
 *
 * Usage: npx tsx validation/m14/fixtures/bash/probe-bash-unset-shapes.mts
 */
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const found: string[] = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[] = []
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    if (!/\.(sh|bash|zsh)$/i.test(rel)) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size <= 1048576) found.push(abs) } catch { /* absent */ }
  }
}
found.sort()

type Shape = { files: Set<string>; sites: number }
const shapes = new Map<string, Shape>()
const bump = (k: string, f: string) => {
  let s = shapes.get(k); if (!s) shapes.set(k, s = { files: new Set(), sites: 0 })
  s.files.add(f); s.sites++
}
let codeSites = 0
let nameableVar = 0
let nameableFunc = 0
let publishesTheName = 0
let noSymbol = 0
const samples: string[] = []

for (const f of found) {
  let text = ""
  try { text = readFileSync(f, "utf8") } catch { continue }
  // A cheap pre-filter that cannot miss a `unset` WORD (it may over-include; the tree decides).
  if (!/\bunset\b/.test(text)) continue
  let r: any
  try { r = await parseFile(f, path.relative(CR, f).split(path.sep)[0], { projectRoot: "x" } as any) } catch { continue }
  const { getParser } = await import("../../../../src/ast/engine.ts") as any
  const p = await getParser("bash")
  const pr: any = await p.parse(text, f)
  const stack = [pr.rootNode]
  while (stack.length) {
    const n: any = stack.pop()
    if (n.type === "unset_command") {
      codeSites++
      const argTexts: string[] = []
      let hasFlag = false
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c) continue
        if (c.type === "command_name") continue
        if (c.type === "word" && String(c.text).startsWith("-")) { hasFlag = true; continue }
        if (c.type === "word" || c.type === "variable_name") argTexts.push(String(c.text))
      }
      const syms = new Set((r?.symbols ?? []).map((s: any) => String(s.name)))
      for (const a of argTexts) {
        if (a === "") continue
        const isIdent = /^[A-Za-z_][A-Za-z0-9_]*$/.test(a)
        const subscript = a.includes("[")
        const dynamic = a.includes("$")
        const shape = dynamic ? "computed-operand" : subscript ? "subscript-explicit" : isIdent ? (hasFlag ? "plain-with-flag" : "plain") : "other"
        bump(shape, f)
        if (isIdent && !hasFlag) {
          // `unset VAR` with a plain name: does the name denote a variable this file publishes?
          if (syms.has(a)) { publishesTheName++; samples.push(`${path.relative(CR, f)}  unset ${a}`) }
          else noSymbol++
        }
        if (hasFlag && isIdent) nameableFunc++
        if (!hasFlag && isIdent) nameableVar++
      }
    }
    for (let i = 0; i < n.childCount; i++) stack.push(n.child(i))
  }
}

// The `--` and implicit forms the walk above treats as words are counted in their own shape bucket.
console.log(`UNSET SHAPES — whole admitted bash population (${found.length} .sh/.bash/.zsh files, 1 MiB cap)`)
console.log(`  unset_command sites on the tree            : ${codeSites}`)
console.log("")
console.log(`  ${"shape".padEnd(20)} ${"sites".padStart(6)} ${"files".padStart(6)}`)
for (const [k, v] of [...shapes.entries()].sort((a, b) => b[1].sites - a[1].sites)) {
  console.log(`  ${k.padEnd(20)} ${String(v.sites).padStart(6)} ${String(v.files.size).padStart(6)}`)
}
console.log("")
console.log(`  plain \`unset VAR\` operands                 : ${nameableVar}`)
console.log(`     of those, the name IS a variable this file publishes : ${publishesTheName}`)
console.log(`     of those, the name is published NOWHERE in the file  : ${noSymbol}`)
console.log(`  \`unset -f FN\` operands (a declared function) : ${nameableFunc}`)
console.log("")
for (const s of samples.slice(0, 10)) console.log(`    ${s}`)
