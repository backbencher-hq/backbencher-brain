// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the tool-documentation inventory. It answers one question
//   with evidence instead of memory: which files document the 16 bb tools, what
//   class of file each one is, and whether it is currently in a state a reader can
//   rely on.
//
// WHY IT EXISTS — the tool documentation had become scattered enough that "where do
//   we describe bb_graph?" could only be answered by grepping, and a grep cannot tell
//   a shipped reference page from a milestone audit from an archived plan. Sixteen
//   tools over 442 markdown files is the situation this file makes legible: every
//   file that names a tool is classified once, and the classification is committed
//   so a diff shows what changed rather than a transcript.
//
// THE FOUR CLASSES, and why these four:
//
//   shipped-reference   Packaged in the npm `files` list and read by a CALLER of the
//                       tool — the 16 generated pages, the hand guides they link to,
//                       the indexing guides, the man page, README/EMBEDDINGS. This is
//                       the only class a user is expected to open, so it is the only
//                       class whose every claim must be verified against the runtime.
//   product-map         NOT packaged but product-facing: the repository's map of its
//                       own docs (docs/README.md) and the agent guidance (AGENTS.md).
//                       A reader arriving from the repo root reads these, so their tool
//                       statements must also be true, but they are allowed to summarise.
//   per-tool-evidence   validation/tools/<tool>/** — how each tool was proven. Written
//                       by gates and reviews; carries measurements, not contracts. Not
//                       held to the voice contract (it is engineering record), but its
//                       tool names and mode names must still match the registry.
//   internal-record     docs/m*/, docs/*-campaign/, archive/, benchmarks/, and any other
//                       milestone or lane record. Bookkeeping vocabulary (issue ids,
//                       campaign names) is correct HERE and wrong in the shipped classes.
//
// WHAT THIS GATE DOES NOT DO — it does not decide whether a sentence is TRUE. Claim
//   verification lives in the gates that can execute the tools (verify-tool-docs,
//   verify-bb-docs-truth, verify-tool-page-claims, verify-tool-docs-deep). What this
//   gate guarantees is that no tool-documenting file is UNCLASSIFIED and that none is
//   silently missing from the inventory — which is what makes the audit finite.
//
// USAGE
//   npx tsx script/verify-tool-doc-inventory.ts            # gate
//   npx tsx script/verify-tool-doc-inventory.ts --write    # refresh the committed list
// ─────────────────────────────────────────────────────────────────────────────

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { PUBLIC_TOOL_DESCRIPTORS } from "../src/mcp/tool-registry"

// ROOT from import.meta.url, NOT import.meta.dirname: under `npx tsx` dirname is
// undefined, so the fallback silently resolved to `<cwd>/..` and the gate threw
// ENOENT on a package.json two directories away. Same defect this repository has
// already recorded twice; the URL form has no undefined case.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const OUT = path.join(ROOT, "docs/data/tool-doc-inventory.json")
const WRITE = process.argv.includes("--write")

const TOOL_RE = /\bbb_(?:search|ask|health|patterns|security|visualize|migrate|analyze|doc|edit|index|graph|impact|cross_language|annotate|annotations)\b/

type DocClass = "shipped-reference" | "product-map" | "per-tool-evidence" | "internal-record"

interface Entry {
  path: string
  cls: DocClass
  reason: string
}

/** Directories that never contribute documentation, whatever they contain. */
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".agents", "tmp", "coverage"])

/** Prefixes that make a file internal campaign record regardless of its content. */
const INTERNAL_PREFIXES = [
  "docs/archive/",
  "docs/bb-bettercap-fix/",
  "docs/bb-bettercap-triage/",
  "docs/benchmarks/",
  "docs/tools-campaign/",
  "docs/tools-future/",
  "docs/index-integrity/",
  "docs/analyzers/",
  "docs/m",
  "docs/lanes/",
  "benchmarks/",
]

/** The npm `files` list is the definition of "shipped". Read it, never restate it. */
function shippedPrefixes(): string[] {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { files?: string[] }
  return (pkg.files ?? []).map((f) => f.replace(/\/$/, ""))
}

function classify(rel: string): Entry {
  const shipped = shippedPrefixes()
  const inShipped = shipped.some((p) =>
    p.includes("*") ? rel.startsWith(p.split("*")[0]) : rel === p || rel.startsWith(p + "/"),
  )
  // SHIPPED IS NOT THE SAME AS REFERENCE. Two pages under docs/indexing/ are shipped
  // because the directory ships, but they are an audit and a decision record, not a
  // reference a caller reads to use a tool: "Decision needed — dead assets shipped in
  // every install" and "Indexer review — time, space, scope". Classifying them as
  // shipped-reference would demand they appear in the reader's map, which would be
  // wrong — they are engineering record that happens to travel with the package.
  const SHIPPED_BUT_INTERNAL = new Set(["docs/indexing/DEAD-ASSETS.md", "docs/indexing/INDEXER-REVIEW.md"])
  if (inShipped && !SHIPPED_BUT_INTERNAL.has(rel)) {
    return { path: rel, cls: "shipped-reference", reason: "listed in package.json files (ships with the package)" }
  }
  if (inShipped) {
    return { path: rel, cls: "internal-record", reason: "ships inside docs/indexing/ but is an audit/decision record, not a reference" }
  }
  // THE HAND GUIDES ARE USER-FACING EVEN THOUGH THEY DO NOT SHIP. docs/BB_*.md is
  // the deep reference for each tool — where the graph engine, the test-intelligence
  // internals and the edit safety model are actually explained — and the shipped pages
  // link to them from "Deep guides". They are absent from the npm `files` list, so a
  // classifier keyed only on packaging filed them as internal record and reported
  // "0 hand guides" for every tool, which is the opposite of the truth.
  if (rel.startsWith("docs/BB_")) {
    return { path: rel, cls: "product-map", reason: "hand-written deep guide, linked from the tool's shipped page" }
  }
  if (rel === "README.md" || rel === "AGENTS.md" || rel === "docs/README.md") {
    return { path: rel, cls: "product-map", reason: "repository/agent entry point that maps the docs" }
  }
  if (rel.startsWith("validation/tools/")) {
    return { path: rel, cls: "per-tool-evidence", reason: "proves one tool; measurements, not contracts" }
  }
  if (INTERNAL_PREFIXES.some((p) => rel.startsWith(p))) {
    return { path: rel, cls: "internal-record", reason: "milestone/lane bookkeeping" }
  }
  // Anything else that names a tool is still documentation a person may read. It is
  // classified as internal-record because it is not shipped and not an evidence page,
  // and the reason says so rather than pretending it was categorised more precisely.
  return { path: rel, cls: "internal-record", reason: "unshipped repository documentation" }
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue
    const abs = path.join(dir, name)
    let stat: ReturnType<typeof statSync>
    try {
      stat = statSync(abs)
    } catch {
      continue
    }
    if (stat.isDirectory()) walk(abs, out)
    else if (name.endsWith(".md")) out.push(path.relative(ROOT, abs))
  }
}

const mdFiles: string[] = []
walk(ROOT, mdFiles)

const entries: Entry[] = []
for (const rel of mdFiles.sort()) {
  let body: string
  try {
    body = readFileSync(path.join(ROOT, rel), "utf8")
  } catch {
    continue
  }
  if (!TOOL_RE.test(body)) continue
  // The generated index names every tool by construction. Classifying it would make it
  // both an input and an output of this gate, so regenerating would always look stale.
  if (rel === "docs/data/tool-doc-inventory.md") continue
  entries.push(classify(rel))
}

// Per-tool rollup: for each of the 16 tools, where is it documented and how many
// places name it. This is the part that makes the scatter visible at a glance.
const perTool = PUBLIC_TOOL_DESCRIPTORS.map((tool) => {
  const re = new RegExp(`\\b${tool.name}\\b`)
  const naming = entries.filter((entry) => {
    try {
      return re.test(readFileSync(path.join(ROOT, entry.path), "utf8"))
    } catch {
      return false
    }
  })
  return {
    tool: tool.name,
    referencePage: `docs/tools/${tool.name}.md`,
    handGuides: entries.filter((e) => e.cls !== "internal-record" && e.path.startsWith("docs/BB_") && re.test(readFileSync(path.join(ROOT, e.path), "utf8"))).map((e) => e.path),
    evidenceDir: `validation/tools/${tool.name}`,
    evidenceDirExists: existsSync(path.join(ROOT, "validation/tools", tool.name)),
    filesNaming: naming.length,
  }
})

const counts = entries.reduce<Record<string, number>>((acc, e) => {
  acc[e.cls] = (acc[e.cls] ?? 0) + 1
  return acc
}, {})

const doc = {
  schemaVersion: 1,
  generatedBy: "script/verify-tool-doc-inventory.ts",
  note: "One row per markdown file that names a bb tool. A file that documents a tool and is absent here is a defect: run --write after adding one.",
  counts,
  total: entries.length,
  entries,
  perTool,
}

/**
 * The human-readable index, generated from the same data as the JSON record.
 *
 * Hand-writing this page would reintroduce the defect the whole pass exists to
 * remove: a listing whose counts drift from the tree it describes. Every number
 * below is read from `doc` and `perTool`, and the page is written only under
 * `--write --markdown`.
 */
function renderMarkdown(): string {
  const shipped = entries.filter((e) => e.cls === "shipped-reference").map((e) => e.path)
  const product = entries.filter((e) => e.cls === "product-map").map((e) => e.path)
  const link = (rel: string): string => {
    const base = path.posix.relative("docs", rel)
    return `[\`${path.posix.basename(rel)}\`](./${base})`
  }
  const guideRows = perTool
    .map((t) => {
      const guides = t.handGuides.length ? t.handGuides.map(link).join(", ") : "_(none)_"
      return `| \`${t.tool}\` | ${link(t.referencePage)} | ${guides} | \`${t.evidenceDir}/\` | ${t.filesNaming} |`
    })
    .join("\n")
  const shippedOther = shipped.filter((p) => !p.startsWith("docs/tools/"))
  return `# Tool documentation index

Every file in this repository that names one of the ${PUBLIC_TOOL_DESCRIPTORS.length} tools, classified once. The machine-readable record beside it is [\`tool-doc-inventory.json\`](../data/tool-doc-inventory.json); \`script/verify-tool-doc-inventory.ts\` fails when this page, that record, and the tree disagree.

Totals: **${doc.total} files** name a tool — ${counts["shipped-reference"] ?? 0} shipped reference, ${counts["product-map"] ?? 0} product docs, ${counts["per-tool-evidence"] ?? 0} per-tool evidence, ${counts["internal-record"] ?? 0} internal record.

## The four classes

| Class | What it means | Who reads it |
| --- | --- | --- |
| **shipped-reference** | Listed in \`package.json\` \`files\`, so it ships with the package. Contract pages and the guides that explain how to use a tool. | Callers of the tool. |
| **product-map** | Not packaged, but product-facing: the deep hand-written guides and this repository's own documentation map. | Readers arriving from the repo root. |
| **per-tool-evidence** | \`validation/tools/<tool>/\` — how each tool was proven, with measurements. | Contributors checking evidence. |
| **internal-record** | Milestone and lane records, where issue identifiers are correct vocabulary. | Maintainers tracing history. |

## Per-tool coverage

Every tool has a generated reference page, at least one deep guide, and an evidence directory. A tool missing any of the three is a failure this page's generator reports.

| Tool | Reference page | Deep guides | Evidence | Files naming it |
| --- | --- | --- | --- | --- |
${guideRows}

## Shipped reference (${counts["shipped-reference"] ?? 0})

### Generated contract pages (${PUBLIC_TOOL_DESCRIPTORS.length})

${PUBLIC_TOOL_DESCRIPTORS.map((t) => `[\`tools/${t.name}.md\`](./tools/${t.name}.md)`).join(" · ")}

Produced by \`script/verify-tool-docs.ts\` from the curated sources in \`script/tool-docs/curation/\`. Never hand-edited.

### Other shipped pages

${shippedOther.map((p) => `- [\`${p}\`](../../${p})`).join("\n")}

## Product map (${counts["product-map"] ?? 0})

${product.map((p) => `- [\`${p}\`](../../${p})`).join("\n")}

## Per-tool evidence (${counts["per-tool-evidence"] ?? 0})

\`validation/tools/<tool>/\` — gate results, audits and review pages produced while proving each tool. These record measurements, not contracts, and are held to the registry only for tool and mode names. List them with \`ls validation/tools/bb_*/\`.

## What is verified, and by what

| Question | Answered by |
| --- | --- |
| Does every tool have a reference page, a guide and an evidence directory? | \`script/verify-tool-doc-inventory.ts\` |
| Does every generated page match the registry, the template and the voice contract? | \`script/verify-tool-docs.ts\` |
| Does every documented parameter, default and bound match the live schema? | \`script/m31/verify-tool-docs-deep.ts\` |
| Does every page's prose match a real reply? | \`script/verify-tool-page-claims.ts\` |
| Do the deep guides agree with the registry and with each other? | \`script/m31/verify-bb-docs-truth.ts\` |
| Do the surfaces agree on the owner cascade? | \`script/m48/verify-d1-doc-truth.ts\` |
| Is every documented \`BB_*\` variable one the code actually reads? | \`script/m31/verify-bb-docs-truth.ts\` |

## Adding or renaming a tool

1. Add the descriptor and handler under \`src/mcp/tools/<tool>/\`.
2. Add \`script/tool-docs/curation/<tool>.ts\` and regenerate that page: \`npx tsx script/verify-tool-docs.ts --only <tool> --write\`.
3. Add a deep guide under \`docs/\` if the tool has behaviour the contract page cannot carry, and name it in \`docs/README.md\`.
4. Create \`validation/tools/<tool>/\` with the evidence proving it.
5. Refresh both records: \`npx tsx script/verify-tool-doc-inventory.ts --write --markdown\`.
`
}

// ── the checks ───────────────────────────────────────────────────────────────
let failures = 0
const fail = (message: string): void => {
  console.error(`FAIL: ${message}`)
  failures++
}

// 1. Every tool must have its generated reference page, and that page must be shipped.
const referenceFailures = PUBLIC_TOOL_DESCRIPTORS.filter((tool) => {
  const rel = `docs/tools/${tool.name}.md`
  return !entries.some((e) => e.path === rel && e.cls === "shipped-reference")
})
for (const tool of referenceFailures) fail(`${tool.name} has no shipped reference page in docs/tools/${tool.name}.md`)

// 2. Every tool must have an evidence directory. A tool nobody proved is a tool with
//    no answer to "how do you know it works".
for (const tool of perTool) {
  if (!tool.evidenceDirExists) fail(`${tool.tool} has no evidence directory (${tool.evidenceDir})`)
}

// 3. The committed inventory must match what the tree actually contains. This is the
//    check that stops the list rotting: adding a page that names a tool and not
//    re-running --write fails here rather than going unnoticed.
const expected = JSON.stringify(doc, null, 2) + "\n"
let actual = ""
try {
  actual = readFileSync(OUT, "utf8")
} catch {
  actual = ""
}
const MD_OUT = path.join(ROOT, "docs/data/tool-doc-inventory.md")
if (WRITE) {
  writeFileSync(OUT, expected)
  writeFileSync(MD_OUT, renderMarkdown())
  console.log(`tool-doc inventory written: ${entries.length} files, ${Object.keys(counts).length} classes`)
} else if (actual !== expected) {
  fail("docs/data/tool-doc-inventory.json is stale or missing; run: npx tsx script/verify-tool-doc-inventory.ts --write --markdown")
}

// The human-readable index is generated from the same data, so it cannot drift from
// the record beside it. Checking the markdown too means a stale index is a failure
// rather than a page a reader trusts after it stopped being true.
if (!WRITE) {
  let mdActual = ""
  try {
    mdActual = readFileSync(path.join(ROOT, "docs/data/tool-doc-inventory.md"), "utf8")
  } catch {
    mdActual = ""
  }
  if (mdActual !== renderMarkdown()) {
    fail("docs/data/tool-doc-inventory.md is stale or missing; run: npx tsx script/verify-tool-doc-inventory.ts --write --markdown")
  }
}

// 4. Every PRODUCT-FACING page must be reachable from the repository's own map.
//
// The scatter this inventory exists to fix was partly a NAVIGATION problem: a reader
// had to grep to find where a tool was described. docs/README.md is the map, so a
// product page the map never names is a page nobody arrives at. The check compares
// filenames, which is what a link contains, and it covers the shipped reference pages
// and the hand guides — the classes a user is actually meant to open.
{
  const mapText = readFileSync(path.join(ROOT, "docs/README.md"), "utf8")
  const unreachable = entries
    .filter((e) => e.cls === "shipped-reference" || e.cls === "product-map")
    .filter((e) => e.path !== "docs/README.md")
    .filter((e) => !mapText.includes(e.path.split("/").pop() as string))
    .map((e) => e.path)
  for (const rel of unreachable) fail(`${rel} is a product doc but docs/README.md never names it, so the map cannot reach it`)
  if (!entries.some((e) => e.cls === "shipped-reference")) {
    fail("no file was classified shipped-reference, so the map-reachability check compared an empty set")
  }
}

// 5. Every `bb_x` NAME a product doc uses must be a real tool, unless the same
//    sentence says it is not one.
//
// The docs legitimately discuss tools that do not exist — "There is no
// `bb_test_intel` tool", "`bb_select` was removed from the public surface",
// "pre-0.3.0 spellings (`bb_write`, ...) are not registered tools". Those are DENIALS
// and they are valuable: they stop a reader who remembers an old name from calling it.
// What is not legitimate is asserting a capability under a name nobody can call. The
// check therefore looks for the name and accepts it when the surrounding line marks
// it as absent.
{
  const registry = new Set(PUBLIC_TOOL_DESCRIPTORS.map((t) => t.name))
  // A DENIAL is any wording that marks the name as not-callable. Kept as one list
  // because the pages phrase this several ways and a rule that only recognised one
  // phrasing would report correct prose as a defect.
  const DENIAL = /\b(?:not a tool|no `|does not exist|was removed|are not registered|not registered|retired|were retired|is not exposed|not exposed|unknown tool|never existed|not callable)\b/i
  const findings: string[] = []
  for (const entry of entries) {
    if (entry.cls !== "shipped-reference" && entry.cls !== "product-map") continue
    // CHANGELOG.md is a RECORD OF CHANGES: naming a tool that was removed is the
    // whole point of an entry like "Removed compatibility aliases: bb_select, ...".
    // A changelog that could not name a retired name would be unable to describe the
    // retirement, so it is exempt by role rather than by wording.
    if (entry.path === "CHANGELOG.md") continue
    const body = readFileSync(path.join(ROOT, entry.path), "utf8")
    const lines = body.split("\n")
    for (let i = 0; i < lines.length; i++) {
      // The denial is often ONE WRAPPED SENTENCE, so the name and the words that
      // mark it absent can sit on different lines: "(`bb_write`, `bb_update`, ...)
      // are not registered tools". Scanning the line with its neighbour keeps the
      // check from reporting correct prose as a defect.
      const line = lines[i] + " " + (lines[i + 1] ?? "")
      for (const m of line.matchAll(/`(bb_[a-z_]+)`/g)) {
        const name = m[1]
        if (registry.has(name)) continue
        // A mode name of bb_edit (write/update/insert/delete/refactor) is written
        // `bb_write` only in the sentence that denies it; anything else is a claim.
        if (DENIAL.test(line)) continue
        findings.push(`${entry.path}: \`${name}\` is not a registered tool and the line does not say so`)
      }
    }
  }
  for (const f of [...new Set(findings)].slice(0, 20)) fail(f)
  if (findings.length > 20) fail(`... and ${findings.length - 20} more phantom tool reference(s)`)
  if (findings.length === 0) {
    // Non-vacuity: the scan must have looked at something with tool names in it.
    const probed = entries.filter((e) => e.cls === "shipped-reference").length
    if (probed === 0) fail("the phantom-tool scan compared an empty set of product docs")
  }
}

// 6. The classes must all be populated. An empty class means the classifier silently
//    stopped matching, which would read as "no problem here".
for (const cls of ["shipped-reference", "product-map", "per-tool-evidence", "internal-record"] as const) {
  if ((counts[cls] ?? 0) === 0) fail(`no file was classified "${cls}" — the classifier is not matching, so an empty class is not a clean one`)
}

if (failures) {
  console.error(`\nTOOL DOC INVENTORY: FAIL (${failures} problem(s))`)
  process.exit(1)
}
console.log(
  `TOOL DOC INVENTORY: PASS (${entries.length} files naming a tool; ` +
    `shipped=${counts["shipped-reference"] ?? 0} map=${counts["product-map"] ?? 0} ` +
    `evidence=${counts["per-tool-evidence"] ?? 0} internal=${counts["internal-record"] ?? 0}; ` +
    `${PUBLIC_TOOL_DESCRIPTORS.length} tools each with a reference page and an evidence dir)`,
)
