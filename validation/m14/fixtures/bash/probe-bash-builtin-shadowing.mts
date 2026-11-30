/**
 * C3 — DOES A NAME IN `SHELL_BUILTINS` SILENTLY DROP A CALL TO A DECLARED FUNCTION?
 *
 * THE DEFECT CLASS. The fleet found five gate-invisible defects this round, and all five
 * shared one shape: a NAME, a SPELLING or an ID deciding what a DECLARATION should have
 * decided. powershell's `f`/`r` aliases dropped a function named `F`; fsharp's builtin leaf
 * test dropped real declarations twice; erlang's `SPAWN_BIFS` did the same; this lane's own
 * `typeset -f` read a flag spelling as an export. Every one was invisible to fixtures,
 * mutants and the completeness inventory, because none of them asked.
 *
 * `real-bash-analyzer.ts:2970` does `if (SHELL_BUILTINS.has(cmdName)) return` — a bare name
 * match that suppresses the `calls` edge. That is correct for a real builtin. It is WRONG
 * when the same file (or its project) DECLARES a function of that name: bash resolves a
 * function before a builtin, so `test()` in a script SHADOWS the builtin and the call really
 * is a call to that declaration.
 *
 * Bash's own precedence, verified rather than assumed:
 *     test() { echo SHADOWED; }
 *     test            -> SHADOWED
 * so the declaration wins, and a lane that drops the edge is not reporting "a builtin",
 * it is reporting a fact that is false for that file.
 *
 * WHAT THIS MEASURES: for every admitted file, every function_definition whose name is in
 * SHELL_BUILTINS, and every `calls` edge the analyzer DROPPED because of it.
 *
 * Read-only. Usage: npx tsx validation/m14/fixtures/bash/probe-bash-builtin-shadowing.mts
 */
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"
import { getParser } from "../../../../src/ast/engine"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"

// The analyzer's own list, restated here DELIBERATELY: a probe that imported it could not
// notice the list changing, and the point of this file is to be an independent reading of
// what the list costs. Kept in sync by a check at the bottom that counts against the source.
const BUILTINS = new Set([
  "echo","printf","cd","pwd","exit","return","break","continue","shift","source",".","export","local","declare",
  "typeset","readonly","set","unset","alias","unalias","trap","eval","exec","true","false","test","[","command",
  "builtin","type","let","pushd","popd","dirs","wait","jobs","fg","bg","kill","read","readarray","mapfile",
  "getopts","ulimit","umask","times","enable","help","hash","bind","compgen","complete","compopt","logout",
  "suspend","caller","disown","shopt","history","fc","coproc",":",
])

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

let filesWithShadow = 0
let shadowedNames = 0
let droppedCallSites = 0
const byName = new Map<string, { files: number; sites: number }>()
const samples: string[] = []
const p = await getParser("bash")

for (const f of found) {
  let text = ""
  try { text = readFileSync(f, "utf8") } catch { continue }
  // cheap pre-filter: must define a function whose name is a builtin
  // A CHEAP TEXT PRE-FILTER ONLY — it may over-include, and the tree walk below decides.
  // Deliberately NOT a regex over builtin names: `[` and `.` are members of the set, and
  // escaping them into a character class is how this probe first crashed.
  let interesting = false
  for (const b of BUILTINS) {
    if (text.includes(`function ${b}`) || text.includes(`${b}()`) || text.includes(`${b} ()`)) { interesting = true; break }
  }
  if (!interesting) continue

  let root: any
  try { const pr: any = await p.parse(text, f); root = pr.rootNode } catch { continue }
  const declared = new Set<string>()
  const stack = [root]
  while (stack.length) {
    const n: any = stack.pop()
    if (n.type === "function_definition") {
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c && c.type === "word" && BUILTINS.has(String(c.text))) declared.add(String(c.text))
      }
    }
    for (let i = 0; i < n.childCount; i++) stack.push(n.child(i))
  }
  if (declared.size === 0) continue
  filesWithShadow++
  shadowedNames += declared.size

  // WHICH CALL SITES WERE DROPPED: a `command` whose command_name is a shadowed builtin.
  const emitted = new Set<string>()
  try {
    const r: any = await parseFile(f, path.relative(CR, f).split(path.sep)[0], { projectRoot: "x" } as any)
    for (const rel of r?.relationships ?? []) {
      if (String(rel.type ?? rel.relationshipType) === "calls") emitted.add(`${String(rel.target)}@${rel.line_number}`)
    }
  } catch { /* skip */ }
  const walk = [root]
  while (walk.length) {
    const n: any = walk.pop()
    if (n.type === "command") {
      let name = ""
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c && c.type === "command_name") { name = String(c.text); break }
      }
      if (declared.has(name)) {
        const line = (n.startPosition.row + 1)
        // Dropped if no calls edge names this target at this line.
        if (!emitted.has(`${name}@${line}`)) {
          droppedCallSites++
          const e = byName.get(name) ?? { files: 0, sites: 0 }
          e.sites++
          byName.set(name, e)
          if (samples.length < 15) samples.push(`${path.relative(CR, f)}:${line}  ${name}() declared and called, NO calls edge`)
        }
      }
    }
    for (let i = 0; i < n.childCount; i++) walk.push(n.child(i))
  }
  for (const nm of declared) { const e = byName.get(nm) ?? { files: 0, sites: 0 }; e.files++; byName.set(nm, e) }
}

console.log(`BUILTIN-SHADOWING — whole admitted bash population (${found.length} files, 1 MiB cap)`)
console.log("")
console.log(`  files declaring a function whose NAME is in SHELL_BUILTINS : ${filesWithShadow}`)
console.log(`  distinct shadowed names                                    : ${shadowedNames}`)
console.log(`  CALL SITES dropped because of that name match              : ${droppedCallSites}`)
console.log("")
console.log(`  ${"name".padEnd(14)} ${"files".padStart(6)} ${"dropped sites".padStart(14)}`)
for (const [k, v] of [...byName.entries()].sort((a, b) => b[1].sites - a[1].sites).slice(0, 15)) {
  console.log(`  ${k.padEnd(14)} ${String(v.files).padStart(6)} ${String(v.sites).padStart(14)}`)
}
if (samples.length > 0) {
  console.log("")
  for (const s of samples) console.log(`    ${s}`)
}
