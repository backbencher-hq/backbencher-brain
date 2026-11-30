/**
 * EVERY PATH THE BASH DOC NAMES, CLASSIFIED — not grepped.
 *
 * WHY A CLASSIFIER AND NOT `grep -o | test -f`. A naive sweep of this page reports citations as
 * broken that are not, and the fleet has already been burned by exactly that: erlang's first
 * citation audit reported 14 broken of which ALL 14 were the audit's fault. Three ways a plain
 * existence test lies here:
 *
 *   1. A NEGATIVE citation — the page names a path precisely to say it does NOT exist
 *      (`bash.md:4595` does this for `script/verify-honesty.ts`, telling the reader the right path
 *      is `script/m14/verify-honesty.ts`). Striking it would delete a correct warning.
 *   2. A CORPUS path — `duckdb/test/sqlite/validate_tags_usage.sh` lives under the corpus root,
 *      not this repository, so it is absent from the checkout by design.
 *   3. A NON-PATH token — a fixture id (`bash/unset-ruled-bd6`), a mutant id
 *      (`bash/edge-lines-dropped`) or a hash all contain `/` and would be reported missing.
 *
 * So each candidate is classified, and only the residue that is a REAL repository path and is
 * absent is reported. The classifier prints its own census, so a small broken count next to a
 * small candidate count is visible as a weak test rather than read as a clean bill.
 *
 * Read-only. Usage: npx tsx validation/m14/fixtures/bash/probe-bash-doc-citations.mts
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..")
const DOC = path.join(ROOT, "docs/analyzers/bash.md")
const text = readFileSync(DOC, "utf8")
const lines = text.split("\n")

// Candidate tokens: things that look like a repository-relative path.
const CANDIDATE = /(?:^|[\s`(·|])((?:src|script|scripts|validation|docs|wasm|test|tests|fixtures)\/[A-Za-z0-9_./@{}-]+)/g

type Kind =
  | "exists"
  | "absent-repo-path"      // a real path in this repo that is missing  <- the defect
  | "negative-citation"     // the page says this path does NOT exist
  | "fixture-id"            // bash/<name>, a fixture id not a path
  | "mutant-id"             // bash/<name> in a mutant context
  | "corpus-path"           // lives under the corpus root, absent by design
  | "not-a-path"            // a node type, hash, or prose fragment

const FIXTURE_IDS = new Set(
  execFileSync("bash", ["-c", `ls ${path.join(ROOT, "validation/m14/fixtures/bash")} 2>/dev/null`], { encoding: "utf8" })
    .split("\n").filter(Boolean).map((f) => f.replace(/\.(expectation\.json|sh|mts|ts|txt)$/, "")),
)

const results = new Map<string, { kind: Kind; lines: number[] }>()
for (let i = 0; i < lines.length; i++) {
  const line = lines[i]
  for (const m of line.matchAll(CANDIDATE)) {
    const raw = m[1].replace(/[.,;:)]+$/, "")
    if (raw.length === 0) continue
    let kind: Kind
    const abs = path.join(ROOT, raw)
    if (existsSync(abs)) {
      kind = "exists"
    } else if (raw.includes("{") || raw.includes("}")) {
      // A BRACE GLOB is written as shorthand for several REAL directories
      // (`validation/m14/fixtures/{c,clean,csharp,html,sql}/…`). It is not a path the page claims
      // exists, so testing it is the audit's error — this classifier's first run reported two of
      // these as broken, which is the erlang lesson (an audit that indicts itself) happening again.
      kind = "not-a-path"
    } else if (/^script\/[a-z-]+\.ts$/.test(raw) && !raw.startsWith("script/m14/")) {
      // Named in the page as the WRONG path that must not be used. The tell is on the line OR in
      // the two lines that follow it — the page writes "`npx …` — **not** `script/x.ts`, which …
      // does not exist", so the disqualifying words sit AFTER the token, not beside it.
      const window = lines.slice(Math.max(0, i - 1), i + 3).join(" ")
      kind = /does not exist|which\s*$|\bnot\b/i.test(window) ? "negative-citation" : "absent-repo-path"
    } else if (/^validation\/m14\/fixtures\/bash\//.test(raw) && FIXTURE_IDS.has(raw.replace(/^validation\/m14\/fixtures\/bash\//, "").replace(/\.(sh|mts|ts|txt)$/, ""))) {
      kind = "exists"
    } else if (/^(fixtures|tests?|test)\//.test(raw) || /\b(bash|sh|zsh)\//.test(raw)) {
      kind = "fixture-id"
    } else if (/\.(sh|bash|zsh|bats)$/.test(raw) && !raw.startsWith("validation/")) {
      kind = "corpus-path"
    } else {
      kind = "absent-repo-path"
    }
    const e = results.get(raw) ?? { kind, lines: [] }
    e.lines.push(i + 1)
    results.set(raw, e)
  }
}

const byKind = new Map<Kind, string[]>()
for (const [p, e] of results) {
  const a = byKind.get(e.kind) ?? []
  a.push(p)
  byKind.set(e.kind, a)
}

console.log(`BASH DOC CITATION AUDIT — ${DOC}`)
console.log(`  candidate path-like tokens: ${results.size}`)
console.log("")
for (const [k, list] of [...byKind.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${k.padEnd(20)} ${String(list.length).padStart(4)}`)
}
console.log("")
const broken = byKind.get("absent-repo-path") ?? []
if (broken.length > 0) {
  console.log(`BROKEN — a real repository path the page names, which is absent:`)
  for (const p of broken) console.log(`  ${p}   (${results.get(p)!.lines.join(", ")})`)
} else {
  console.log("BROKEN: 0 — every path the page presents as a repository path resolves")
}
const neg = byKind.get("negative-citation") ?? []
if (neg.length > 0) {
  console.log("")
  console.log(`NEGATIVE CITATIONS (the page names these to say they do NOT exist — NOT defects):`)
  for (const p of neg) console.log(`  ${p}   (${results.get(p)!.lines.join(", ")})`)
}
