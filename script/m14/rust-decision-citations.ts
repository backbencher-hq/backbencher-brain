#!/usr/bin/env tsx
/**
 * DECISION CITATIONS — every `RUST-D<n>` the lane CITES must exist in the spec's register.
 *
 * ## The defect this closes
 *
 * `docs/analyzers/rust.md`, `src/ast/real-rust-analyzer.ts` and `RUST-STATE.md` cited `RUST-D31` for a
 * month while `script/m14/spec/rust-completeness.json` stopped at `RUST-D30` — and `RUST-D31` through
 * `RUST-D43` were cited in prose as a RANGE the register never contained. A citation to a decision that
 * does not exist is unfalsifiable in exactly the way `RUST-STATE.md`'s own header complains about for
 * the missing ledger files: nobody reading the code can check the rule it names.
 *
 * Nothing checked it. `verify-analyzer-docs.ts` counts sections and cells, the grammar audit checks node
 * names, the mutants check emitted edges — a decision ID was prose on one side and a JSON array on the
 * other, and the two were never compared. This is that comparison.
 *
 *   npx tsx script/m14/rust-decision-citations.ts                       # the shipped files
 *   npx tsx script/m14/rust-decision-citations.ts --spec a.json --scan b.md   # any pair (a pre-fix tree)
 *
 * Exit: 0 = every citation resolves, 1 = a citation names a decision the register does not hold,
 * 2 = usage / unreadable input.
 *
 * The reverse direction (a registered decision nothing cites) is reported as INFO, never as a failure:
 * a register entry is allowed to be cited only from the spec's own notes.
 */
import { readFileSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")
const SPEC = path.join(ROOT, "script/m14/spec/rust-completeness.json")
const DEFAULT_SCAN = [
  "src/ast/real-rust-analyzer.ts",
  "docs/analyzers/rust.md",
  "validation/m14/verification/RUST-STATE.md",
]

const argv = process.argv.slice(2)
const specPath = (() => {
  const i = argv.indexOf("--spec")
  return i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : SPEC
})()
const scans: string[] = (() => {
  const out: string[] = []
  for (let i = 0; i < argv.length; i++) if (argv[i] === "--scan" && argv[i + 1]) out.push(path.resolve(argv[++i]))
  return out.length > 0 ? out : DEFAULT_SCAN.map((p) => path.join(ROOT, p))
})()

let spec: any
try {
  spec = JSON.parse(readFileSync(specPath, "utf8"))
} catch (e: any) {
  console.error(`rust-decision-citations: cannot read spec ${specPath}: ${e.message}`)
  process.exit(2)
}

// The register is `design_decision.decisions[]`, whose `id` is the citation key (`RUST-D31`, `R15`, …).
const registered = new Set<string>()
for (const d of spec?.design_decision?.decisions ?? []) {
  const id = String(d?.id ?? "").trim()
  if (id) registered.add(id)
}
if (registered.size === 0) {
  console.error(`rust-decision-citations: spec ${specPath} holds no design_decision.decisions[].id — nothing to check against`)
  process.exit(2)
}

// A citation is `RUST-D<n>` (the lane's canonical spelling) in code, doc or ledger. The legacy short
// ids (`R15`, `D2`) are NOT matched: they collide with ordinary prose (`D2` in a fixture name), and a
// false positive here would make the check unmaintainable rather than strict.
const CITATION = /\bRUST-D(\d+)\b/g
// A RECORD of a wrong citation is not a citation. The doc's completeness paragraph preserves the
// former text ("RUST-D1…RUST-D43", "`RUST-D43` was a phantom citation") so the correction can be read,
// and quoting an id is exactly what a phantom record has to do. So: a MARKDOWN PARAGRAPH that names the
// phantom itself (`/\bphantom\b/i`) is exempt as a whole, and the exemption is PRINTED with the ids it
// covered. There is no exemption for CODE: a comment in `real-rust-analyzer.ts` asserts a decision.

type Row = { file: string; line: number; id: string; text: string }
const citations: Row[] = []
const exempt: Row[] = []
const unreadable: string[] = []
for (const file of scans) {
  let text: string
  try {
    text = readFileSync(file, "utf8")
  } catch {
    unreadable.push(file)
    continue
  }
  const isDoc = file.endsWith(".md")
  // Paragraph-level exemption for the doc: a blank line ends a paragraph.
  const paragraphs = text.split(/\n\s*\n/)
  const exemptLineRanges: Array<[number, number]> = []
  if (isDoc) {
    let lineNo = 1
    for (const para of paragraphs) {
      const n = para.split("\n").length
      if (/\bphantom\b/i.test(para)) exemptLineRanges.push([lineNo, lineNo + n - 1])
      lineNo += n + 1
    }
  }
  text.split("\n").forEach((line, i) => {
    const lineNo = i + 1
    const exemptLine = isDoc && exemptLineRanges.some(([a, b]) => lineNo >= a && lineNo <= b)
    for (const m of line.matchAll(CITATION)) {
      const row = { file: path.relative(ROOT, file), line: lineNo, id: m[0], text: line.trim().slice(0, 160) }
      if (exemptLine) exempt.push(row)
      else citations.push(row)
    }
  })
}

const cited = new Set(citations.map((c) => c.id))
const phantom = citations.filter((c) => !registered.has(c.id))
const uncited = [...registered].filter((id) => !cited.has(id)).sort((a, b) => {
  const na = Number(a.replace(/\D/g, "")), nb = Number(b.replace(/\D/g, ""))
  return na - nb || a.localeCompare(b)
})

console.log(`rust-decision-citations: ${registered.size} registered decision id(s) in ${path.relative(ROOT, specPath)}`)
console.log(`  scanned            ${scans.length - unreadable.length} file(s), ${citations.length} citation(s), ${cited.size} distinct id(s)`)
if (unreadable.length > 0) console.log(`  NOT READ           ${unreadable.length} file(s): ${unreadable.map((f) => path.relative(ROOT, f)).join(", ")}`)
console.log(`  citations resolved ${citations.length - phantom.length}`)
console.log(`  PHANTOM            ${phantom.length}  <- MUST BE 0 (a cited decision the register does not hold)`)
if (exempt.length > 0) {
  const ids = [...new Set(exempt.map((e) => e.id))].join(", ")
  console.log(`  quoted, exempt     ${exempt.length} mention(s) of ${ids} — recorded as a FORMER citation, not asserted`)
}

if (phantom.length > 0) {
  console.log("")
  for (const p of phantom) console.log(`  ${p.file}:${p.line}  ${p.id}  ${p.text}`)
  console.log("\nFAIL — a citation names a decision no register entry defines. Either add the entry or remove the citation.")
  process.exit(1)
}

if (uncited.length > 0) {
  console.log(`\n  INFO: registered but never cited from code/doc/ledger (${uncited.length}): ${uncited.join(", ")}`)
}
console.log("\nPASS — every decision the lane cites exists in the register.")
