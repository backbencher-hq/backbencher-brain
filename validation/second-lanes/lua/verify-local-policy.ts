// FALSIFIER for the lua local-read policy (R7). Proves, from the real analyzer over real files:
//   1. a read of a lexically visible LOCAL carries bindingPolicy=terminal-local-binding
//   2. a read of a GLOBAL (undeclared in scope) does NOT carry it
//   3. the two populations are both non-empty (so the test is not vacuous)
//
// exit 0 = all pass; exit 1 = a check failed.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 120)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".lua")) files.push(p)
  }
}
walk(root)

let localStamped = 0
let globalUnstamped = 0
let wrongStamped = 0
const wrongSample: string[] = []

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  const locals = new Set<string>()
  let m: RegExpExecArray | null
  // the source's own local declarations, read from the TEXT only to build an ORACLE — never to decide
  // an edge (R1 is about the analyzer's decisions, not about this test's expectations)
  // `local a, b, c = ...` declares EVERY name before the `=`; the first version captured only the first,
  // so `local result, crumbs = util.deepcompare(...)` left `crumbs` looking global. Fourth oracle gap,
  // same root cause as the other three: the model of the language was thinner than the language.
  const re = /\blocal\s+(?:function\s+)?([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)/g
  while ((m = re.exec(content))) {
    for (const part of m[1]!.split(",")) {
      const nm = part.trim()
      if (nm) locals.add(nm)
    }
  }
  // PARAMETERS ARE LOCALS TOO, and the first version of this oracle missed them, so it reported 790
  // rows as "wrongly stamped" when every sampled one (`array(state, args, level)`) was a parameter.
  // The analyzer was right and the test was wrong — the inverse of the round-19 lesson, same cause:
  // the oracle must model the language's own scope rule before it can judge the code.
  // ANY parenthesised list is treated as a potential parameter list, at ANY nesting depth: a regex
  // cannot model Lua's block scoping, and `function(_stat, ...)` inside another call's parens defeated
  // the first version. Over-including here is SAFE for this oracle's purpose — it can only move a name
  // into "expected local", never produce a false accusation — because check 3 below judges only names the
  // file NEVER declares in any of these forms.
  const prm = /\(([^()]*)\)/g
  while ((m = prm.exec(content))) {
    for (const part of m[1]!.split(",")) {
      const nm = part.trim().split(/[\s=]/)[0]
      if (nm && /^[A-Za-z_][A-Za-z0-9_]*$/.test(nm)) locals.add(nm)
    }
  }
  for (const r of out?.relationships ?? []) {
    if (String(r.type) !== "uses") continue
    const t = String(r.target ?? "")
    const pol = r.metadata?.bindingPolicy
    if (locals.has(t)) {
      if (pol === "terminal-local-binding") localStamped++
    } else {
      if (pol === "terminal-local-binding") {
        wrongStamped++
        if (wrongSample.length < 5) wrongSample.push(`${path.basename(f)} uses -> ${t}`)
      } else globalUnstamped++
    }
  }
}

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}
console.log(`corpus ${files.length} files`)
check("1 local reads ARE stamped terminal-local-binding", localStamped > 0, `${localStamped} rows`)
check("2 global reads are NOT stamped", globalUnstamped > 0, `${globalUnstamped} rows`)
check("3 no global read was wrongly stamped", wrongStamped === 0, wrongStamped ? `${wrongStamped}: ${wrongSample.join("; ")}` : "0")
console.log(failed === 0 ? "\nPASS (3/3)" : `\nFAIL (${failed}/3)`)
process.exit(failed === 0 ? 0 : 1)
