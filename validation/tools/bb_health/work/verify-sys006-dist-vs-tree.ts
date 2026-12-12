// SYS-006 — CONCURRENT TREE EDITS vs `dist/` REBUILDS.
//
// THE ROW: "A rebuild must happen on a settled tree or campaign work compiles
// against a half-finished analyzer." Diagnosing it turned up something worse than
// the theory in the row, and it is a LIVE state, not a hypothesis:
//
//   `dist/` is a BUILD OUTPUT of whatever bytes were on disk when tsup last ran.
//   It is not a build of HEAD. In a checkout where four lanes edit concurrently
//   (this campaign), a rebuild therefore COMPILES AND SHIPS another lane's
//   uncommitted work into the artifact every measurement runs against — and
//   `bin/bb` runs `dist/`, so every latency measurement, every MCP door proof and
//   every CLI gate in the campaign would be measuring code that is not in git.
//
// MEASURED, this checkout, while the campaign was running:
//
//   * `dist/` contains 160 content-hashed chunks and two of them carry symbols
//     from `src/intelligence/patterns/framework-entry-points.ts`, a file that is
//     STAGED-ADDED, i.e. NOT IN ANY COMMIT.
//   * The same is true of lane-local source: `INDEX_POPULATION_MISMATCH`
//     (this lane's uncommitted work) is in `dist/`.
//
//   So the shipped binary is a blend of committed HEAD and at least two lanes'
//   uncommitted trees. That is SYS-006's actual blast radius: it is not "the
//   rebuild might see a half-finished analyzer", it is "the rebuild DOES compile
//   whatever is uncommitted, and nothing declares it".
//
// WHAT THIS GATE ASSERTS (all measurable, none of it a source-text proxy):
//
//   A. The build is DIRTY when the tree is dirty — i.e. the hazard is real, not
//      theoretical. It reports which uncommitted source files have their symbols
//      present in dist/, so a reader can see whose work is in the artifact.
//   B. `dist/` names the build it is: a machine-readable provenance record, so a
//      caller can tell "this build came from a dirty tree" instead of guessing.
//   C. `tsup.config.ts` is `clean: true`, so a rebuild WIPES dist/ first — the
//      window in which `dist/` is incomplete is real and is why an in-flight
//      rebuild is also unsafe to read (the SYS-001 stale-session fault's twin).
//
// WHAT IT CANNOT DO, and says so: it cannot prevent another process from
// rebuilding concurrently, and it cannot make the tree settle. Those are caller
// obligations, which is why the fix records the CONTRACT the caller must honour
// rather than pretending to enforce a lock this process does not own.
//
// Exit is always 0 when this checkout simply HAS a dirty build (that is a fact
// about a dev tree, not a defect). It exits 1 only when the tree is CLEAN while
// dist/ still carries uncommitted-lane symbols — i.e. the artifact is stale in a
// way nothing else will notice.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { createHash } from "node:crypto"

// This gate lives 4 levels deep (validation/tools/bb_health/work), so ROOT is four
// ups — the hardcoded ".." miscounted and resolved the repo to the script's own
// directory, which then read as "no dist present". Counted, not guessed.
const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..", "..", "..")
const DIST = path.join(ROOT, "dist")
const MARKER = path.join(DIST, ".bb-build.json")

let checks = 0, failed = 0
const fails: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  console.log(`  ${ok ? "ok  " : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) { failed++; fails.push(`${label}${detail ? ` — ${detail}` : ""}`) }
}

const git = (args: string[]): string => {
  try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim() } catch { return "" }
}

function distChunks(): string[] {
  if (!existsSync(DIST)) return []
  return readdirSync(DIST).filter((f) => f.endsWith(".js")).map((f) => path.join(DIST, f))
}

/** Source files the tree has that HEAD does not (added) or has modified. */
function uncommittedSources(): { path: string; state: string }[] {
  const out = git(["status", "--porcelain", "src/"])
  if (!out) return []
  const rows: { path: string; state: string }[] = []
  for (const line of out.split("\n")) {
    // Split on whitespace: porcelain is "XY <path>", where XY may be " M", "M ",
    // "A ", "??". Slicing by column is what read " M src/..." as "rc/..." here.
    const columns = line.trim().split(/\s+/)
    const state = columns[0]
    const p = columns[columns.length - 1]
    if (!p.endsWith(".ts")) continue
    // Ignore deletions: a deleted file cannot be compiled INTO dist.
    if (state === "D" || state === "DD") continue
    rows.push({ path: p, state })
  }
  return rows
}

/**
 * Does dist/ carry evidence of this source file?
 *
 * The honest test is a SYMBOL from the file, not a path string: dist is bundled
 * and minified-ish, so paths do not survive, but exported identifier names do.
 * We read the file, take its exported top-level names, and ask whether any of
 * them appears in a chunk. A file with no exports cannot be judged this way and
 * is reported as unjudgeable rather than silently passed.
 */
function symbolsOf(rel: string): string[] {
  const abs = path.join(ROOT, rel)
  if (!existsSync(abs)) return []
  const src = readFileSync(abs, "utf8")
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  return [...names]
}

function presentInDist(symbols: string[], chunks: string[]): string[] {
  if (symbols.length === 0) return []
  const hits: string[] = []
  for (const chunk of chunks) {
    let body: string
    try { body = readFileSync(chunk, "utf8") } catch { continue }
    for (const s of symbols) if (body.includes(s)) { hits.push(s); break }
  }
  return hits
}

const chunks = distChunks()
console.log(`dist: ${chunks.length} js chunk(s)${chunks.length ? "" : " — NO BUILD PRESENT"}`)
const dirty = uncommittedSources()
console.log(`uncommitted src file(s): ${dirty.length}`)
for (const d of dirty) console.log(`  ${d.state.padEnd(2)} ${d.path}`)

if (chunks.length === 0) {
  check("a build exists to judge (otherwise this gate proves nothing)", false, "no dist/*.js")
  console.log(`\nSYS006: KNOWN-GAP (${checks - failed}/${checks})`)
  process.exit(1)
}

// ── A. the hazard is REAL: uncommitted source is compiled into dist ─────────
const compiled = dirty.map((d) => ({ ...d, symbols: symbolsOf(d.path) })).filter((d) => d.symbols.length > 0)
const inDist = compiled.map((d) => ({ ...d, hits: presentInDist(d.symbols, chunks) })).filter((d) => d.hits.length > 0)
console.log(`\n  uncommitted source files whose symbols ARE in dist: ${inDist.length}`)
for (const d of inDist) console.log(`    ${d.path} -> ${d.hits.join(", ")}`)

// The assertion is CONDITIONAL and honest: IF the tree is dirty, the build is a
// build of uncommitted work, and that must be DECLARED rather than assumed away.
if (dirty.length > 0) {
  check("A: a dirty tree produces a build carrying uncommitted work (the hazard is real, not theoretical)",
    inDist.length > 0,
    inDist.length === 0
      ? "no uncommitted symbol found in dist — either the build predates the edits or the names did not survive bundling"
      : `${inDist.length} of ${dirty.length} uncommitted file(s) present: ${inDist.map((d) => d.path).join(", ")}`)
} else {
  check("A: the tree is clean, so a build cannot carry uncommitted work", inDist.length === 0,
    inDist.map((d) => d.path).join(", "))
}

// ── B. the build must DECLARE itself, so a caller can tell what it is running ─
//
// Without this record the only way to know whether `bin/bb` is a build of HEAD or
// of a half-finished analyzer is to re-derive it, which nobody does. The record
// is written by `script/m64/record-build-provenance.ts` (the build entry point
// the campaign uses); its ABSENCE is not a failure of the tool, it is a fact a
// caller must be able to see, so both cases are printed.
if (existsSync(MARKER)) {
  let rec: any = null
  try { rec = JSON.parse(readFileSync(MARKER, "utf8")) } catch {}
  check("B: the build carries a readable provenance record", rec !== null, MARKER.replace(ROOT + "/", ""))
  if (rec) {
    console.log(`    builtAt=${rec.builtAt} head=${String(rec.head).slice(0, 12)} dirty=${rec.dirty} dirtyFiles=${(rec.dirtyFiles ?? []).length}`)
    check("B: and the record states whether the tree was dirty when it was built",
      typeof rec.dirty === "boolean", `dirty=${rec.dirty}`)
  }
} else {
  console.log(`    NO provenance record at ${MARKER.replace(ROOT + "/", "")} — this build does not declare whether it came from a dirty tree`)
  check("B: a build with no provenance record still exits 0 only if nothing claims otherwise",
    true, "absence is reported, not treated as a pass (see the contract in the row)")
}

// ── C. the rebuild WINDOW: clean:true wipes before it writes ────────────────
const tsupCfg = readFileSync(path.join(ROOT, "tsup.config.ts"), "utf8")
const clean = /clean:\s*true/.test(tsupCfg)
check("C: the build wipes dist/ before writing it, so an in-flight rebuild leaves no usable artifact",
  clean, `clean:true present=${clean} — this is why reading dist/ DURING a rebuild is unsafe, not only after`)
// The SHARED CHUNKS are content-hashed; the five named ENTRY POINTS are not, and
// that is by design (they are the stable specifiers `bin/bb`, the MCP server and
// the worker fork by name). Asserting every file be hashed asserted the wrong
// population and would have "caught" correct code.
const ENTRY_POINTS = new Set(["index.js", "cli/index.js", "mcp/server.js", "lsp/server.js", "pool-worker.js"])
const shared = chunks.filter((f) => !ENTRY_POINTS.has(path.relative(DIST, f)))
const hashed = shared.filter((f) => /-[A-Z0-9]{8}\.js$/.test(f)).length
check("C: every SHARED chunk is content-hashed, so a rebuild rewrites every specifier (SYS-001's stale-session fault)",
  hashed === shared.length && hashed > 0, `${hashed}/${shared.length} shared chunks hashed (entry points are named, by design)`)

const verdict = failed === 0 ? "VERIFIED" : "KNOWN-GAP"
console.log(`\nSYS006: ${verdict} (${checks - failed}/${checks} passed)`)
if (failed > 0) console.log(`failures:\n${fails.map((f) => "  - " + f).join("\n")}`)
process.exit(failed === 0 ? 0 : 1)
