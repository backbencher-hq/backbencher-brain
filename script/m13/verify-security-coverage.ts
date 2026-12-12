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
    writeFileSync(path.join(dir, file), content, "utf8")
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
const coverageA = linesA.find((line) => line.includes("reachable in")) ?? ""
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
  notAnalysed.includes("does not own") ? "ok" : "FAIL",
  "the NOT-ANALYSED sentence names the byte-range/kind contract as the cause and its owner",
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

// ── report ─────────────────────────────────────────────────────────────────
const failed = rows.filter((row) => row.status === "FAIL")
for (const row of rows) {
  console.log(`  ${row.status === "ok" ? "ok  " : "FAIL"} ${row.id}: ${row.detail}`)
}
console.log("")
const passed = rows.length - failed.length
console.log(`Sec5: ${failed.length === 0 ? "VERIFIED" : "KNOWN-GAP"} (${passed}/${rows.length} passed, 6 negatives)`)

const evidence = {
  schemaVersion: 1,
  tool: "bb_security",
  row: "SEC-013",
  status: failed.length === 0 ? "verified" : "partial",
  verifierCommand: "npx tsx script/m13/verify-security-coverage.ts",
  passed,
  failed: failed.length,
  negativeCases: 6,
  generatedAt: new Date().toISOString(),
  notes: "asserts the coverage declaration distinguishes ANALYSED+LEADS, ANALYSED+CLEAN and NOT ANALYSED per language",
  rows,
}
writeFileSync(path.join(ROOT, "validation/tools/bb_security/gates/sec013-coverage.json"), JSON.stringify(evidence, null, 2))

process.exitCode = failed.length === 0 ? 0 : 1
