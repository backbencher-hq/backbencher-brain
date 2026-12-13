// SEC-013 gate — the per-language COVERAGE declaration.
//
// The defect: the answer reported `leads tier: N language(s) present`, which says
// a language is SUPPORTED and says nothing about whether any of it was measured.
// Measured on SampleApp: 3,242 indexed files in dart/tsx/typescript/python produced
// ZERO leads while javascript produced 36 — and the specs are alive (5/5 fire on
// synthetic vulnerable shapes), so those zeros were a pipeline fact, not a clean
// scan. "Scanned and clean" and "never analysed" are different answers.
//
// This gate drives the REAL handler over three indexed fixtures under an isolated
// BB_DATA_DIR and asserts the declaration distinguishes the three states:
//
//   ANALYSED+LEADS   a language with reachable symbols that produced a lead
//   ANALYSED+CLEAN   a language with reachable symbols that produced none
//   NOT ANALYSED     a leads-tier language where NOTHING reached the engine
//
// A gate that cannot fail is worse than no gate: this one asserts the NOT
// ANALYSED sentence is ABSENT when every language is reachable, and present when
// one is not, so neither a permanently-on nor a permanently-off implementation
// passes. RED is proved by planting the pre-fix handler (no coverage line at all).
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const WORK = path.join(ROOT, "validation/tools/bb_security/work")
const DATA = path.join(ROOT, "validation/tools/bb_security/bbdata-sec013-gate")

interface Row {
  id: string
  status: "ok" | "FAIL"
  detail: string
}
const rows: Row[] = []
let id = 0
function check(status: "ok" | "FAIL", detail: string): void {
  rows.push({ id: `S13.${++id}`, status, detail })
}

function bb(args: string[], dir: string): { out: string; code: number; stderr: string } {
  try {
    // Drive the SOURCE entry, never `bin/bb`: `bin/bb` imports the compiled
    // `dist/cli/index.js`, so a gate built on it measures whatever the last
    // build wrote rather than the tree under test. A concurrent build that
    // happens to carry the previous code turns a planted mutant into a false
    // GREEN — measured here, where the pre-fix mutant passed the whole suite
    // because `dist/` still held the fix.
    const out = execFileSync("npx", ["tsx", "src/cli/index.ts", ...args], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: DATA },
      stdio: ["ignore", "pipe", "pipe"],
    })
    return { out, code: 0, stderr: "" }
  } catch (error: any) {
    return { out: String(error?.stdout ?? ""), code: Number(error?.status ?? 1), stderr: String(error?.stderr ?? "") }
  }
}

function indexFixture(name: string, files: Record<string, string>): string {
  const dir = path.join(WORK, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content, "utf8")
  }
  const result = bb(["index", dir, "--force"], dir)
  if (result.code !== 0) {
    check("FAIL", `fixture ${name} failed to index: ${result.stderr.slice(0, 400)}`)
  }
  return dir
}

function coverageLines(out: string): string[] {
  return out
    .split("\n")
    .filter((line) => line.startsWith("[coverage:"))
}

rmSync(DATA, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })

// ── fixture A: every language reachable, one of them producing a lead ────────
const fixtureAnalysed = indexFixture("fixture-sec013-analysed", {
  "app.js": `const { exec } = require('child_process');\nfunction handler(req, res) {\n  exec(\`ping -c 1 \${req.query.host}\`, (err, out) => res.send(out));\n}\n`,
  "run.sh": `#!/usr/bin/env bash\nout=$(curl -s "$URL")\neval "$out"\n`,
  // A leads-tier file that yields ZERO symbols: over the indexer's 1 MiB
  // full-AST limit and comment-only, so the structural fallback finds nothing to
  // record. It is invisible in a symbol ratio yet it is part of the file
  // population the percentage describes. Without it this fixture cannot exercise
  // the denominator property, and the check would be asserting against a
  // population that has no such file — vacuous.
  "assets/bundle.js": "// " + "x".repeat(2_300_000) + "\n",
})
const answerA = bb(["tool", "bb_security", "--dir", fixtureAnalysed, "--args", '{"limit":50}'], fixtureAnalysed)
const linesA = coverageLines(answerA.out)

check(
  answerA.code === 0 ? "ok" : "FAIL",
  `analysed fixture answers (exit ${answerA.code})`,
)
check(
  linesA.length > 0 ? "ok" : "FAIL",
  `the answer carries a [coverage: ...] declaration (${linesA.length} line(s))`,
)
// Select the ANALYSED line by the property it carries, not by a phrase that the
// wording can drop: the file count moved out of the per-language clause when the
// denominator gap was added, and a selector pinned to the old phrasing silently
// found nothing and failed three checks for a formatting reason.
const coverageA = linesA.find((line) => line.includes(" symbol(s) reachable") && !line.includes("excluded")) ?? ""
check(
  coverageA.includes("javascript ") && coverageA.includes(" symbol(s) reachable") && coverageA.includes("/")
    ? "ok"
    : "FAIL",
  `the declaration reports reachable-vs-total per language (${coverageA.slice(0, 120) || "absent"})`,
)
check(
  coverageA.includes(" lead(s)") ? "ok" : "FAIL",
  "the declaration reports the leads each language produced beside its coverage",
)
// The distinction that matters: with every language reachable, the NOT ANALYSED
// sentence MUST NOT appear. This is the half a permanently-on implementation fails.
check(
  !linesA.some((line) => line.includes("NOT ANALYSED")) ? "ok" : "FAIL",
  "no NOT-ANALYSED sentence when every leads-tier language is reachable",
)
check(
  coverageA.includes("genuinely scanned and clean") ? "ok" : "FAIL",
  "an analysed language with no leads is called scanned-and-clean, not silent",
)

// ── fixture B: a leads-tier language where NOTHING reaches the engine ───────
const fixtureUnanalysed = indexFixture("fixture-sec013-notanalysed", {
  "models.dart": `// declarations only: one module symbol, no executable unit\nlibrary models;\n\npart "widgets.dart";\n`,
  "app.js": `const { exec } = require('child_process');\nfunction handler(req, res) {\n  exec(\`ping -c 1 \${req.query.host}\`, (err, out) => res.send(out));\n}\n`,
})
const answerB = bb(["tool", "bb_security", "--dir", fixtureUnanalysed, "--args", '{"limit":50}'], fixtureUnanalysed)
const linesB = coverageLines(answerB.out)
const notAnalysed = linesB.find((line) => line.includes("NOT ANALYSED")) ?? ""

check(answerB.code === 0 ? "ok" : "FAIL", `not-analysed fixture answers (exit ${answerB.code})`)
check(
  notAnalysed.length > 0 ? "ok" : "FAIL",
  `the answer NAMES the language nothing reached (${notAnalysed.slice(0, 100) || "absent"})`,
)
check(
  notAnalysed.includes("dart") ? "ok" : "FAIL",
  "the NOT-ANALYSED sentence names dart, the language with zero reachable symbols",
)
check(
  notAnalysed.includes("ABSENCE OF ANALYSIS") ? "ok" : "FAIL",
  "the NOT-ANALYSED sentence says a zero there is an absence of analysis, not a clean result",
)
check(
  // The property: the sentence must say the cause lives OUTSIDE this tool, so a
  // reader knows the zero is not something bb_security can lower by scanning
  // more. Asserting one literal phrase made this check fail on a correct
  // rewording (it did, in this pass) — so it accepts either wording of the same
  // claim rather than pinning a sentence.
  notAnalysed.includes("fixable inside this tool") || notAnalysed.includes("does not own")
    ? "ok"
    : "FAIL",
  "the NOT-ANALYSED sentence says the cause lives outside this tool, not that scanning more would fix it",
)
// The other language in the same answer IS reachable, so it must not be swept
// into the NOT-ANALYSED list — the sentence must be per-language, not per-project.
check(
  !notAnalysed.includes("javascript") ? "ok" : "FAIL",
  "a reachable language in the same project is NOT named as not-analysed",
)
// And the count of languages is explained: 2 present, 1 not analysed.
check(
  notAnalysed.includes("1 file(s), 1 symbol(s), 0 reachable") ? "ok" : "FAIL",
  "the NOT-ANALYSED sentence reports the file/symbol counts behind the zero",
)

// ── the fixture index must be able to prove what it claims ──────────────────
// No plausible number is emitted when the census cannot be read: drive the
// handler with a store whose symbol table is present but the project has no rows.
const fixtureEmpty = indexFixture("fixture-sec013-empty", { "README.md": `# nothing executable here\n` })
const answerC = bb(["tool", "bb_security", "--dir", fixtureEmpty, "--args", '{"limit":50}'], fixtureEmpty)
check(
  answerC.code === 0 ? "ok" : "FAIL",
  `a project with no leads-tier files still answers (exit ${answerC.code})`,
)
check(
  coverageLines(answerC.out).every((line) => !line.includes("NOT ANALYSED")) ? "ok" : "FAIL",
  "a project with no leads-tier language has no NOT-ANALYSED claim",
)

// ── the three properties added for the second sweep ────────────────────────
// (i) THE DENOMINATOR. A file that yielded no symbol is invisible in a symbol
// ratio, so a language could show a high reachable share while whole files in it
// contributed nothing. The declaration must say so rather than let the ratio
// imply the population was fully described.
const analysedCov = coverageLines(answerA.out).find((line) => line.includes("reachable")) ?? ""
check(
  analysedCov.includes("yielded no symbol at all") ? "ok" : "FAIL",
  "files that produced NO symbol are named, not silently dropped from the denominator",
)

// (ii) THE TWO EXCLUSIONS ARE SEPARATE FACTS. "too big to slice" and "not an
// executable unit" are acted on differently, so one combined "not reachable"
// count would be the same two-causes-one-sentence defect SEC-013 removed.
const excludedLine =
  coverageLines(answerA.out).find((line) => line.includes("excluded from reachable")) ?? ""
check(
  excludedLine.length > 0 ? "ok" : "FAIL",
  "the answer declares what it excluded from reachable, in its own sentence",
)
check(
  excludedLine.length === 0 ||
    (excludedLine.includes("container symbol(s) (not an executable unit)") &&
      !excludedLine.includes("64 KiB engine body limit"))
    ? "ok"
    : "FAIL",
  "a container exclusion is named as a container, not lumped with a size exclusion",
)

// (iii) THE BYTE-RANGE CAUSE IS ATTRIBUTED. A file over the indexer's 1 MiB
// full-AST limit publishes no byte range; a small parsed file publishes none
// because its analyzer does not. Reporting only "0 reachable" would make two
// different owners look like one defect.
const bigFixture = indexFixture("fixture-sec013-oversize", {
  // One enormous top-level function, so the file is over the indexer's 1 MiB
  // full-AST limit AND the enclosing body is enormous. The first version of this
  // fixture put the bulk in a leading comment, which the indexer handled as a
  // normal small parse producing one ranged symbol — the check then passed
  // against a file that never took the oversize path, i.e. it was vacuous.
  "big.js": "function giant() {\n" + "  var v = 1;\n".repeat(90_000) + "}\n",
  "small.js": `const x = 1\n`,
})
const answerBig = bb(["tool", "bb_security", "--dir", bigFixture, "--args", '{"limit":50}'], bigFixture)
const bigExcluded = coverageLines(answerBig.out).find((line) => line.includes("excluded from reachable")) ?? ""
const bigNotAnalysed = coverageLines(answerBig.out).find((line) => line.includes("NOT ANALYSED")) ?? ""
// A symbol the engine cannot use must be attributed to a NAMED limit. Two limits
// can apply and both are real: the indexer's 1 MiB full-AST tier (which publishes
// no range at all) and the engine's 64 KiB body limit (a range too long to
// slice). What must not happen is the exclusion going unnamed — that is the
// "two causes, one sentence" defect this row exists to remove, one layer down.
const attributedLimit =
  bigExcluded.includes("64 KiB engine body limit") ||
  bigExcluded.includes("1 MiB full-AST limit") ||
  bigNotAnalysed.includes("over-1 MiB files") ||
  bigNotAnalysed.includes("1 MiB full-AST limit")
check(
  attributedLimit ? "ok" : "FAIL",
  `an unusable symbol is attributed to a NAMED limit, not left as a bare count (${(bigExcluded || bigNotAnalysed).slice(0, 120) || "absent"})`,
)

// (iv) "SCANNED AND CLEAN" MUST NOT OVERCLAIM. A measured case: a symbol holding a
// real `req.query` -> `exec` pair, over the engine's 64 KiB body limit, produced no
// lead because the engine never saw it — while the language line read "genuinely
// scanned and clean". When any symbol in a language was excluded, the clean claim
// must be qualified to the analysed subset, or it is a bill of health for code
// nobody looked at.
const specFiredFixture = indexFixture("fixture-sec013-specfired", {
  "app.js":
    `const { exec } = require("child_process");\n` +
    `function handler(req, res) {\n  const t = req.query.host;\n` +
    `  // padding\n`.repeat(6000) +
    `  exec(t);\n}\n`,
})
const answerSpec = bb(["tool", "bb_security", "--dir", specFiredFixture, "--args", '{"limit":20}'], specFiredFixture)
const specCov = coverageLines(answerSpec.out).find((line) => line.includes("scanned and clean")) ?? ""
check(
  specCov.includes("AMONG THE SYMBOLS ANALYSED") || specCov.length === 0 ? "ok" : "FAIL",
  "when symbols were excluded, the scanned-and-clean claim is qualified to the analysed subset",
)
// And the exclusion itself must be visible in the same answer, so the qualification
// points at something the reader can see.
check(
  coverageLines(answerSpec.out).some((line) => line.includes("excluded from reachable")) ? "ok" : "FAIL",
  "the same answer names what was excluded, so the qualification resolves",
)

// ── report ─────────────────────────────────────────────────────────────────
const NEGATIVES = rows.filter((row) => /not |no |absent|never|rather than|instead of/i.test(row.detail)).length
const failed = rows.filter((row) => row.status === "FAIL")
for (const row of rows) {
  console.log(`  ${row.status === "ok" ? "ok  " : "FAIL"} ${row.id}: ${row.detail}`)
}
console.log("")
const passed = rows.length - failed.length
console.log(`Sec5: ${failed.length === 0 ? "VERIFIED" : "KNOWN-GAP"} (${passed}/${rows.length} passed, ${NEGATIVES} negatives)`)

const evidence = {
  schemaVersion: 1,
  tool: "bb_security",
  row: "SEC-013",
  status: failed.length === 0 ? "verified" : "partial",
  verifierCommand: "npx tsx script/m13/verify-security-coverage.ts",
  passed,
  failed: failed.length,
  negativeCases: NEGATIVES,
  generatedAt: new Date().toISOString(),
  notes: "asserts the coverage declaration distinguishes ANALYSED+LEADS, ANALYSED+CLEAN and NOT ANALYSED per language",
  rows,
}
writeFileSync(path.join(ROOT, "validation/tools/bb_security/gates/sec013-coverage.json"), JSON.stringify(evidence, null, 2))

process.exitCode = failed.length === 0 ? 0 : 1
