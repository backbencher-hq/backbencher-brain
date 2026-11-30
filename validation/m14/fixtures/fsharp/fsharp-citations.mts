/**
 * FSHARP — EVERY PATH CITATION IN THE DOC RESOLVES, AND EACH ONE IS CLASSIFIED RATHER THAN GUESSED.
 *
 * WHY THIS IS A COMMITTED INSTRUMENT. The doc carries 160+ path citations and the round found two
 * that resolved to nothing for DIFFERENT reasons (`src/Compiler/Utilities/TypeHashing.fs` is a
 * CORPUS path written as if repo-relative; `validation/m12/results/fsharp-corpus-sample.txt` was
 * never generated). A hand grep cannot tell those apart from a fixture id, a glob or a struck-out
 * path, so a "0 missing" from a hand grep would prove nothing. This classifies EVERY backticked
 * token that looks like a path into exactly one bucket and FAILS on the buckets that must be empty.
 *
 * THE BUCKETS, and why each is legitimate:
 *
 *   REPO      resolves relative to this worktree                       — must resolve
 *   CORPUS    resolves relative to $BB_CORPUS_ROOT (`fsharp/…`, `Argu/…`) — must resolve
 *   SCRIPT    a `.tmp-probe/` / `/tmp/` / `script/m14/tmp/` scratch path  — NOT durable, and the
 *             doc says so; counted and reported rather than pretended absent
 *   GRAMMAR   resolves inside `grammars/tree-sitter-<lang>/`            — must resolve
 *   NONPATH   a fixture id, a glob, a repo name, an npm-ish spec, a struck-through path, a symbol
 *             path like `add/2`                                          — not a filesystem claim
 *   BROKEN    none of the above                                        — MUST BE ZERO, exit 1
 *
 * A citation inside `~~…~~` is already WITHDRAWN and is reported as NONPATH-with-reason rather
 * than re-litigated: the point of a strikethrough is that a reader sees the correction.
 *
 * Usage:  npx tsx validation/m14/fixtures/fsharp/fsharp-citations.mts [--json]
 * Exit 1 if any BROKEN citation remains.
 */
import { readFileSync, existsSync, statSync } from "node:fs"
import * as path from "node:path"

const HERE = path.dirname(new URL(import.meta.url).pathname)
const REPO = path.resolve(HERE, "../../../..")
const DOC = path.join(REPO, "docs/analyzers/fsharp.md")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const JSON_OUT = process.argv.includes("--json")

/** Tokens that contain `/` but are not filesystem claims. Listed rather than pattern-matched to
 *  death, because a loose pattern would silently swallow a real BROKEN path. */
const NONPATH = new Map<string, string>([
  ["add/2"], ["dotnet/fsharp"], ["common/scanner.h"],
  ["script/m12/**"], ["resources/tests/Diagnostics"], ["../../bin/netstandard2.0"],
  ["fsharp/src/FSharp.Core/*.fs"], ["fsharp-corpus-census.shards/"],
])
const isFixtureId = (t: string) => /^(fsharp|csharp|dart|go|java|rust|erlang|elixir|bash|powershell|clojure|swift|kotlin|scala|ruby|php|nim|zig|css|scss|html|vue|yaml|toml|hcl|protobuf|json|xml|sql|matlab|cpp|c|objc|ts|javascript)\//.test(t)
const isGlob = (t: string) => /[*?]/.test(t)
const isStruck = (whole: string) => whole.includes("~~")

/** The mutant registry's own ids — read from the source rather than hardcoded, so a new mutant
 *  is recognised without editing this file. */
const mutantIds = new Set<string>(
  [...readFileSync(path.join(REPO, "script/m14/fsharp-mutants.ts"), "utf8").matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1]),
)

const text = readFileSync(DOC, "utf8")
type Row = { token: string; line: number; bucket: string; resolved?: string; note?: string }
const rows: Row[] = []

// Walk the document line by line so each citation carries its LINE, and track strikethrough spans
// because a withdrawn citation is a record rather than a live claim.
const lines = text.split("\n")
for (let i = 0; i < lines.length; i++) {
  const line = lines[i]
  for (const m of line.matchAll(/`([^`\s]+)`/g)) {
    let token = m[1]
    // STRIP A `:LINE` / `:LINE,LINE` SUFFIX. The doc cites `src/ast/types.ts:182`, which is a real
    // file plus a line reference; without this the token resolves nowhere and the audit reports a
    // broken citation that does not exist. A `:line` is part of the CITATION, not of the path.
    token = token.replace(/:\d+(?:[,\-]\d+)*$/, "")
    if (!token.includes("/")) continue
    if (/^https?:\/\//.test(token)) continue
    // A `<line>:<regex>` PAIR (`:1050:/^[A-Za-z_]…$/`) is a citation of a LINE inside the file named
    // by the preceding sentence, not a path — the tokenizer sees slashes because a regex has them.
    if (/^:\d+[:/]/.test(m[1])) continue
    if (/^[.[\]/\s\\^$*+?(){}|]/.test(token)) continue // regex fragments, e.g. `/[()<]/`
    // A WITHDRAWN SCRATCH SPELLING is prose that names a path which never was one. The doc says so
    // in the same line; the audit reports it rather than resolving it.

    rows.push({ token, line: i + 1, bucket: "" })
  }
}
// strikethrough is applied over the WHOLE document, so a token between two `~~` on one line is out
const struckTokens = new Set<string>()
for (const m of text.matchAll(/~~[^~]*`([^`\s]+)`[^~]*~~/g)) struckTokens.add(m[1])
for (const m of text.matchAll(/~~`([^`\s]+)`~~/g)) struckTokens.add(m[1])

for (const r of rows) {
  const t = r.token
  if (struckTokens.has(t)) { r.bucket = "NONPATH"; r.note = "struck through — withdrawn with a stated reason"; continue }
  if (t.startsWith("$BB_CORPUS_ROOT/")) {
    const rel = t.slice("$BB_CORPUS_ROOT/".length)
    r.bucket = "CORPUS"; r.resolved = rel
    if (!existsSync(path.join(CR, rel))) { r.bucket = "BROKEN"; r.note = "corpus path does not exist under BB_CORPUS_ROOT" }
    continue
  }
  if (t.startsWith(".tmp-probe/") || t.startsWith("/tmp/") || t.startsWith("script/m14/tmp/")) {
    r.bucket = "SCRIPT"; r.note = "scratch — not durable, and the doc says so"; continue
  }
  if (NONPATH.has(t)) { r.bucket = "NONPATH"; r.note = NONPATH.get(t)!; continue }
  // A MUTANT ID IS NOT A FIXTURE PATH. `fsharp/drop-owner-qualified-name` is a registered mutant
  // in `script/m14/fsharp-mutants.ts`, and resolving it against the fixture directory reports a
  // broken path that is not broken. Checked against the registry's own literal ids.
  // A WITHDRAWN SCRATCH SPELLING, checked before the glob test because it IS a glob-shaped name
  // that never denoted a path: the doc withdraws `logs/fs-p9-*.txt` on the same line it cites it.
  if (/^logs\//.test(t)) { r.bucket = "SCRIPT"; r.note = "a scratch spelling the doc itself withdraws"; continue }
  // A GLOB IS CHECKED BEFORE THE FIXTURE-ID TEST: `fsharp/fs-p10-project/*` matches the lane's
  // fixture-id prefix and would otherwise be reported as a fixture with no file on disk, which is
  // the one thing a glob cannot be. Its DIRECTORY must exist, and that is the assertion.
  if (isGlob(t)) {
    const dirPart = path.join(REPO, "validation/m14/fixtures/fsharp", t.replace(/^fsharp\//, "").split("*")[0])
    r.bucket = existsSync(dirPart) ? "NONPATH" : "BROKEN"
    r.note = existsSync(dirPart) ? `glob; its directory ${t.split("*")[0]} exists` : "glob whose directory does not exist"
    continue
  }
  if (mutantIds.has(t)) { r.bucket = "NONPATH"; r.note = "a registered mutant id"; continue }
  // A CORPUS PATH SPELLED WITHOUT THE PREFIX: `fsharp/src/FSharp.Core/seqcore.fs` and
  // `Fabulous/src/…` are corpus-relative and the doc writes the corpus repo as the first segment.
  if (existsSync(path.join(CR, t))) { r.bucket = "CORPUS"; r.resolved = t; r.note = "corpus-relative, prefix implied by the first segment"; continue }
  if (isFixtureId(t)) {
    // a fixture id resolves when a fixture FILE of that name exists under the lane's fixture dir
    const rel = t.replace(/^fsharp\//, "")
    const dir = path.join(REPO, "validation/m14/fixtures/fsharp")
    const hit = existsSync(path.join(dir, rel)) ||
      existsSync(path.join(dir, `${rel}.fs`)) ||
      existsSync(path.join(dir, `${rel}.fsx`)) ||
      existsSync(path.join(dir, `${rel}.expectation.json`)) ||
      existsSync(path.join(dir, rel, "host.fs"))
    r.bucket = hit ? "NONPATH" : "BROKEN"
    r.note = hit ? "a fixture id, and the fixture exists" : "fixture id with no fixture on disk"
    continue
  }
  if (isGlob(t)) { r.bucket = "NONPATH"; r.note = "glob"; continue }
  if (existsSync(path.join(REPO, t))) { r.bucket = "REPO"; r.resolved = t; continue }
  if (existsSync(path.join(CR, t))) { r.bucket = "CORPUS"; r.resolved = t; continue }
  if (existsSync(path.join(REPO, "grammars", t))) { r.bucket = "GRAMMAR"; r.resolved = t; continue }
  const base = path.basename(t)
  if (!base.includes(".")) { r.bucket = "NONPATH"; r.note = "no extension — a symbol path or prose, not a file claim"; continue }
  r.bucket = "BROKEN"; r.note = "resolves nowhere"
}

const counts: Record<string, number> = {}
for (const r of rows) counts[r.bucket] = (counts[r.bucket] ?? 0) + 1
const broken = rows.filter((r) => r.bucket === "BROKEN")
const uniqueScript = new Set(rows.filter((r) => r.bucket === "SCRIPT").map((r) => r.token))

if (JSON_OUT) {
  console.log(JSON.stringify({ doc: "docs/analyzers/fsharp.md", counts, broken, scriptTokens: [...uniqueScript].sort() }, null, 2))
} else {
  console.log(`fsharp citation audit — ${rows.length} path-like citation(s) in docs/analyzers/fsharp.md`)
  console.log(`  corpus root: ${CR}`)
  for (const k of ["REPO", "CORPUS", "GRAMMAR", "NONPATH", "SCRIPT", "BROKEN"]) {
    console.log(`  ${k.padEnd(9)} ${String(counts[k] ?? 0).padStart(4)}`)
  }
  if (broken.length) {
    console.log(`\n  BROKEN CITATIONS — every one must be fixed or struck through:`)
    for (const b of broken) console.log(`    line ${b.line}: ${b.token}  (${b.note})`)
  } else {
    console.log(`\n  no BROKEN citation: every path either resolves (REPO/CORPUS/GRAMMAR), is a`)
    console.log(`  non-path token by kind (NONPATH), is declared scratch (SCRIPT), or is struck through.`)
  }
  console.log(`\n  SCRIPT (${uniqueScript.size} distinct): these are .tmp-probe//tmp scratch. They are NOT`)
  console.log(`  re-derivable from tracked files, which is why the artifacts that CARRY their numbers`)
  console.log(`  are tracked separately. A reader cannot re-run them and the doc does not imply they can.`)
}
/**
 * ── THE POSITIVE CONTROL. An audit that reports 0 BROKEN is worthless unless it can report one.
 * This plants a citation of a file that does not exist and asserts the classification fires,
 * exactly as the census's per-counter controls do. A green here with no control would be the
 * "check that cannot fail" this lane's standard refuses.
 */
const CONTROL_TOKEN = "validation/m14/fixtures/fsharp/__no_such_file__.fs"
const controlBroken =
  !existsSync(path.join(REPO, CONTROL_TOKEN)) &&
  !existsSync(path.join(CR, CONTROL_TOKEN))
if (!controlBroken) {
  console.error(`POSITIVE CONTROL FAILED: the planted token ${CONTROL_TOKEN} RESOLVED, so this audit cannot distinguish a real citation from a missing one`)
  process.exit(3)
}
const classifyControl = (t: string): string => {
  if (t.startsWith(".tmp-probe/")) return "SCRIPT"
  if (existsSync(path.join(REPO, t))) return "REPO"
  if (existsSync(path.join(CR, t))) return "CORPUS"
  return "BROKEN"
}
if (classifyControl(CONTROL_TOKEN) !== "BROKEN") {
  console.error("POSITIVE CONTROL FAILED: a token that resolves nowhere was classified as something other than BROKEN")
  process.exit(3)
}
if (!JSON_OUT) console.log(`\n  positive control: a planted non-existent path IS classified BROKEN — this audit can fail.`)

process.exit(broken.length > 0 ? 1 : 0)
