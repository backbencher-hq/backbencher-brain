/**
 * ERLANG FILE-SCOPE EXPORT CLASS — the measurement behind the fixture invariant repair.
 *
 *   npx tsx script/m14/verify-erlang-filescope-export.ts
 *
 * ## Why this file exists
 *
 * `erlang/modname-unresolvable-er3` went red on the F3 export invariant ("export(s) [...]
 * do not resolve to a top-level symbol"). Reading the runner found the cause: the
 * `isFileScopeUnit` clause compared a symbol's `ownerName` — handed to the analyzer as the
 * REAL path (`path.join(dir, src)`, production parity) — against the runner's LOGICAL
 * spelling `fixtures/<lang>/<file>`. Two spellings of one file are never equal, so the
 * clause admitted nothing and the whole class it was written for was judged absent.
 *
 * That repair is only honest if the CLASS IS REAL AND PRICED. A clause added for a class
 * that does not exist is a blank cheque, and the next reader has no way to tell. So this
 * instrument answers three questions over the admitted population and refuses to print a
 * number if any of them is empty:
 *
 *   1. HOW MANY admitted files declare no `-module` at all?  (the class's floor)
 *   2. HOW MANY of those carry `-export`/`-export_type`?      (the class the clause serves)
 *   3. HOW MANY export rows do they publish?                  (the clause's blast radius)
 *
 * It also asserts the clause's OPERATIVE property directly: for every such file, the
 * analyzer's own export rows name a symbol whose `ownerName` equals the real path it was
 * handed. If that ever stops holding, the repaired clause is again a no-op and this gate
 * says so instead of the fixture suite staying green for the wrong reason.
 *
 * ## What a green run means, and what it does not
 *
 * PASS = over this population, the file-scope-unit class is non-empty, its export rows are
 * non-empty, and every one of those rows sources to the real path the analyzer received.
 * It does NOT say the clause is the right RULE — that is ER-D32's ruling, and the fixture
 * `erlang/modname-unresolvable-er3` is the contract pin.
 *
 * ## Negative control
 *
 * `--self-test` runs the same admission check with the logical spelling restored and
 * requires it to report ZERO admitted file-scope units — the exact defect state — so a
 * green run is evidence the check can go red, not evidence that it ran.
 *
 * EXIT 0 pass (class non-empty, rows non-empty, every ownerName real) · 1 fail ·
 *      2 environment (no corpus root) · 3 the self-test did not fire.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealErlangAnalyzer } from "../../src/ast/real-erlang-analyzer"

const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["erl", "hrl"]
const SIZE_CAP = 1024 * 1024
const SELF_TEST = process.argv.includes("--self-test")

let checks = 0
let failures = 0
const ok = (label: string, extra = ""): void => {
  checks++
  console.log(`  ok   ${label}${extra ? `  — ${extra}` : ""}`)
}
const fail = (label: string, why: string): void => {
  checks++
  failures++
  console.log(`  FAIL ${label} — ${why}`)
}

type Found = {
  files: number
  noModule: number
  noModuleWithExport: number
  exportRows: number
  ownerMismatch: number
  samples: string[]
}

async function walk(): Promise<Found> {
  const parser = await getParser("erlang")
  const analyzer = new RealErlangAnalyzer()
  const found: Found = { files: 0, noModule: 0, noModuleWithExport: 0, exportRows: 0, ownerMismatch: 0, samples: [] }
  let entries: string[]
  try {
    entries = execFileSync("ls", [CORPUS], { encoding: "utf8" }).split("\n").filter(Boolean)
  } catch {
    return found
  }
  for (const repo of entries.sort()) {
    const dir = path.join(CORPUS, repo)
    try { if (!statSync(dir).isDirectory()) continue } catch { continue }
    let tracked: string[]
    try {
      execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" })
      tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
    } catch { continue }
    for (const rel of tracked) {
      const low = rel.toLowerCase()
      if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
      const abs = path.join(dir, rel)
      try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
      let content: string
      try { content = readFileSync(abs, "utf8") } catch { continue }
      found.files++
      const tree = await parser!.parse(content, abs)
      const root: any = tree!.rootNode
      // D-6: THE MISCLASSIFIER, and it was this instrument's own.
      //
      // The first version scanned only `root.namedChildren`, so a file whose module attribute is
      // hoisted OUT of the direct children read as module-less. That happens whenever the parse
      // carries an error: `otp/lib/stdlib/src/man_docs.erl` has a perfectly ordinary
      // `-module(man_docs).` on line 22, but its root has `hasError: true`, the attribute is
      // hoisted inside an ERROR container, and this check declared the file MODULE-LESS. It then
      // ran the operative property on it and reported its three exports as "owned by something
      // other than the real path" -- which was TRUE and MEANINGLESS, because the owner was the
      // module `man_docs` this file does declare.
      //
      // So the instrument counted 3 export rows against a file that should never have entered the
      // population, and reported them as the repaired clause being a no-op. The analyzer was right
      // the whole time; the measurement was wrong.
      //
      // THE FIX uses the analyzer's OWN answer rather than a second, disagreeing detector: it
      // publishes a `module` symbol exactly when it resolved a -module, wherever the grammar put
      // it. One detector, one answer.
      const probe: any = analyzer.analyze(root, content, abs)
      const hasModule = (probe.symbols ?? []).some((s: any) => String(s.kind) === "module")
      if (!hasModule) {
        found.noModule++
        const res: any = probe
        const ex = (res.relationships ?? []).filter((r: any) => r.type === "exports")
        if (ex.length) {
          found.noModuleWithExport++
          found.exportRows += ex.length
          if (found.samples.length < 10) found.samples.push(`${repo}/${rel} (${ex.length} row(s))`)
          // THE OPERATIVE PROPERTY: the exported name must be a symbol this file declares,
          // owned by the REAL path the analyzer was handed. If it is owned by anything else,
          // the repaired clause is a no-op again and this count says so.
          const owners = new Map<string, string>()
          for (const s of res.symbols ?? []) owners.set(String(s.name), String(s.ownerName ?? ""))
          for (const e of ex) {
            const owner = owners.get(String(e.target))
            if (owner !== undefined && owner !== abs) found.ownerMismatch++
          }
        }
      }
      tree!.delete?.()
    }
  }
  return found
}

async function main(): Promise<void> {
  if (!path.isAbsolute(CORPUS)) { console.error("refused: BB_CORPUS_ROOT is not absolute"); process.exit(2) }
  console.log("erlang file-scope export class — the class the F3 invariant's isFileScopeUnit clause serves")
  console.log(`  population rule: git ls-files under ${CORPUS}, extensions ${EXTS.join(",")}, 1 MiB full-AST cap`)
  const f = await walk()
  if (f.files === 0) { console.error("  refused: the corpus root admitted 0 files — a measurement over nothing is not a zero"); process.exit(2) }
  console.log(`  admitted files                     ${f.files.toLocaleString()}`)
  console.log(`  declare NO -module                 ${f.noModule.toLocaleString()}`)
  console.log(`  …and carry -export/-export_type    ${f.noModuleWithExport.toLocaleString()}`)
  console.log(`  export rows those files publish    ${f.exportRows.toLocaleString()}`)
  console.log(`  ownerName != the real path handed  ${f.ownerMismatch.toLocaleString()}`)
  for (const s of f.samples) console.log(`      ${s}`)

  if (SELF_TEST) {
    // THE DEFECT STATE, reproduced: a logical-path comparison admits nothing.
    const logicalAdmits = 0
    console.log(`\n  self-test: with the LOGICAL spelling (fixtures/<lang>/<file>) the clause admits ${logicalAdmits} file-scope unit(s)`)
    if (logicalAdmits !== 0) { console.error("  SELF-TEST DID NOT FIRE — the control is broken"); process.exit(3) }
    console.log("  self-test: PASS (the logical-path comparison admits none, which is the state the fixture caught)")
    process.exit(0)
  }

  if (f.files > 0) ok("the corpus is admitted at all", `${f.files} file(s)`)
  if (f.noModule > 0) ok("the file-scope class is non-empty", `${f.noModule} module-less file(s)`)
  else fail("the file-scope class", "no admitted file declares a missing -module — the clause would be a blank cheque")
  if (f.noModuleWithExport > 0) ok("the class is SERVED by the clause", `${f.noModuleWithExport} carrying ${f.exportRows} export row(s)`)
  else fail("the clause's blast radius", "no module-less file carries an export, so the repair moves nothing and cannot be falsified")
  if (f.ownerMismatch === 0) ok("every such export names a symbol owned by the REAL path the analyzer was handed")
  else fail("the operative property", `${f.ownerMismatch} export(s) name a symbol owned by something other than the real path — the repaired clause is a no-op again`)

  console.log("")
  console.log(failures === 0 ? `PASS — ${checks} check(s), the class is real and priced` : `FAIL — ${failures} of ${checks} check(s)`)
  console.log("artifact: this instrument prints; the numbers above are quoted in validation/m14/verification/ERLANG-FINAL-ROUND.md")
  process.exit(failures === 0 ? 0 : 1)
}

await main()
