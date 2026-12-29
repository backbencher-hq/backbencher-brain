// xl-bounded-perf.mts — JAVA-R2-L-008: the bounded (`--changed`) cross-language pass must not
// pay O(project) file I/O for one changed file, and must produce the SAME new-plane result as
// the full pass for the rows it is allowed to withdraw.
//
// WHY IT ASSERTS ON brain_bridge_link / brain_bridge_fact: since 0.3.x the retirement default
// flipped (`retireSynthetic` on), so the LEGACY `is_cross_language` rows are suppressed when the
// new plane owns the same mechanism+files. A probe that counts legacy rows reads 0 on BOTH arms
// and its parity assertion is vacuous — measured on the first cut of this probe (fullRows 0,
// scopedRows 0). The real output of the pass is the stored facts and their links.
//
// It builds a synthetic polyglot project (N JS fetch clients + N Python Flask servers), indexes
// it through the REAL CLI, then runs the evidence pass twice: FULL (no scope) and BOUNDED
// (touchedFileIds = ONE client file). It asserts:
//   1. the project really has bridge links (a population of zero is a control failure),
//   2. the bounded pass leaves the SAME link set as the full pass (narrowing is safe),
//   3. the bounded pass is not slower than the full pass (its purpose).
//
// Run: npx tsx validation/cross-language-fixtures/xl-bounded-perf.mts [--files=120]
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..")
const argN = Number((process.argv.find((a) => a.startsWith("--files=")) ?? "--files=120").split("=")[1] ?? 120)
const N = Number.isFinite(argN) && argN > 0 ? Math.floor(argN / 2) : 60

const work = mkdtempSync(join(tmpdir(), "bb-xl-bounded-"))
const proj = join(work, "proj")
const dataDir = join(work, "data")
mkdirSync(join(proj, "src"), { recursive: true })
mkdirSync(dataDir, { recursive: true })

for (let i = 1; i <= N; i++) {
  writeFileSync(
    join(proj, "src", `srv${i}.py`),
    `from flask import Flask\napp = Flask(__name__)\n\n@app.route('/api/t${i}')\ndef get_t${i}():\n    return {}\n`,
  )
  writeFileSync(join(proj, "src", `cli${i}.js`), `function load${i}() { return fetch('/api/t${i}') }\n`)
}

const tsx = join(ROOT, "node_modules", ".bin", "tsx")
execFileSync(tsx, [join(ROOT, "src/cli/index.ts"), "index", ".", "--force"], {
  cwd: proj,
  env: { ...process.env, BB_DATA_DIR: dataDir, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" },
  stdio: ["ignore", "pipe", "pipe"],
  timeout: 900_000,
})

process.env.BB_DATA_DIR = dataDir
const { getProjectId } = await import(join(ROOT, "src/util/project-id.ts"))
const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
const { applyCrossLanguageEvidence } = await import(join(ROOT, "src/ast/cross-language-evidence.ts"))
const projectId = (getProjectId as (p: string) => string)(proj)
const raw: any = await (BrainDatabase as any).getRawInstance(projectId)
const files = raw.prepare("SELECT id, relative_path FROM brain_file WHERE project_id = ?").all(projectId) as Array<{ id: string; relative_path: string }>
const one = files.find((f) => f.relative_path.endsWith("cli1.js"))
if (!one) throw new Error("fixture missing cli1.js")

const linkSet = (): string[] =>
  (raw.prepare("SELECT contract_key k, define_language dl, request_language rl, mechanism m FROM brain_bridge_link WHERE project_id = ? ORDER BY k, m, dl, rl").all(projectId) as any[]).map(
    (l) => `${l.m}|${l.k}|${l.dl}->${l.rl}`,
  )
const factCount = (): number => Number((raw.prepare("SELECT COUNT(*) n FROM brain_bridge_fact WHERE project_id = ?").get(projectId) as { n: number }).n)

// FULL
const t0 = performance.now()
applyCrossLanguageEvidence(raw, projectId)
const fullMs = Math.round(performance.now() - t0)
const fullLinks = linkSet()
const fullFacts = factCount()

// BOUNDED (touched = one client); the store already holds the full result, which is exactly the
// state a `--changed` run starts from.
const t1 = performance.now()
const scoped = applyCrossLanguageEvidence(raw, projectId, { touchedFileIds: [one.id] })
const scopedMs = Math.round(performance.now() - t1)
const scopedLinks = linkSet()
const scopedFacts = factCount()

const out = {
  files: files.length,
  fullMs,
  scopedMs,
  fullFacts,
  scopedFacts,
  fullLinks: fullLinks.length,
  scopedLinks: scopedLinks.length,
  scoped: scoped.scoped,
}
console.log(JSON.stringify(out, null, 1))

const fail = (msg: string): never => {
  console.log(`FAIL: ${msg}`)
  rmSync(work, { recursive: true, force: true })
  process.exit(1)
}
if (fullLinks.length === 0) fail("the full pass produced 0 bridge links — an empty population measures nothing")
if (JSON.stringify(fullLinks) !== JSON.stringify(scopedLinks)) fail("the bounded pass changed the link set (not parity-safe)")
if (scopedFacts !== fullFacts) fail(`fact count moved under the bounded pass (${fullFacts} -> ${scopedFacts})`)
if (scopedMs > fullMs) fail(`the bounded pass (${scopedMs}ms) was slower than the full pass (${fullMs}ms)`)
console.log(`PASS: bounded ${scopedMs}ms vs full ${fullMs}ms, ${scopedLinks.length} links unchanged`)
rmSync(work, { recursive: true, force: true })
process.exit(0)
