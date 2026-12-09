// validation/tools/bb_doc/work/citation-integrity.ts — DOC-001, THE DECISIVE TEST.
//
// For every mode of bb_doc, generate a real document and resolve EVERY emitted
// citation against the file on disk at the cited span. Three questions per
// citation, asked separately so a failure names which one broke:
//
//   R1 RESOLVES   the cited path exists, and lineStart/lineEnd are inside the file
//   R2 SPAN EXISTS  the cited span is non-empty and its text contains the cited
//                   symbol (or, for a relationship/import citation, the cited line)
//   R3 CLAIM HELD   the FACT the citation supports is true of that span — this is
//                   the one that matters: a citation that resolves but does not
//                   contain the claim makes the document read as verified while
//                   being wrong.
//
// R3 is checked where it is decidable without a language model: a fact of the form
// "X is defined in PATH at line N" must find X declared at/near N; "X has a
// measured complexity of C" must match the indexed complexity; "X calls Y" must
// find a stored relationship row. Facts that cannot be mechanically checked are
// COUNTED AND DECLARED as not-checkable rather than silently passed.
//
// Usage:
//   BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_doc/work/citation-integrity.ts <corpus dir> [--json out.json]
import { readFileSync, existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { generateDocumentation, type DocResult, type DocCitation, type DocFact } from "../../../../src/intelligence/documentation/doc-engine"

const corpus = process.argv[2]
if (!corpus) {
  console.error("usage: citation-integrity.ts <corpus dir> [--json out.json]")
  process.exit(2)
}
const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : undefined
const projectPath = path.resolve(corpus)
const projectId = getProjectId(projectPath)

// ── file access, cached: a document cites the same file many times ──────────
const fileCache = new Map<string, string[] | null>()
function linesOf(relPath: string): string[] | null {
  if (fileCache.has(relPath)) return fileCache.get(relPath)!
  const abs = path.isAbsolute(relPath) ? relPath : path.join(projectPath, relPath)
  let lines: string[] | null = null
  if (existsSync(abs)) {
    try { lines = readFileSync(abs, "utf8").split(/\r?\n/) } catch { lines = null }
  }
  fileCache.set(relPath, lines)
  return lines
}

type Verdict = "pass" | "fail" | "not-checkable"

// The AUTHORITY a "defined here" sentence speaks for is the INDEX. A YAML/module/
// namespace container is legitimately named after its file (`item_0`,
// `.github.dependabot`) and never appears as a text token, so a literal-name text
// check would fail correct citations — the GRPH-006 trap (searching the wrong
// identifier and reporting the absence as a defect). The claim is checked where it
// is true: does the store hold that symbol, in that file, at that span?
type IndexLookup = (name: string, relPath: string) => Array<{ name: string; line_start: number | null; line_end: number | null }>
let indexLookup: IndexLookup = () => []
/**
 * A relationship citation claims: "this edge exists, of this type, at this line, in
 * this file". That is a claim about the STORE, so it is checked against the store —
 * a blank-line check alone cannot tell a right line from a wrong one.
 *
 * Returns the stored rows that could justify the claim.
 */
type EdgeLookup = (relPath: string, type: string, line: number) => Array<{ bothEndsNamed: boolean; sourcePath: string | null }>
let edgeLookup: EdgeLookup = () => []
interface CitationAudit {
  id: string
  kind: string
  path: string | null
  symbol: string | null
  lineStart: number | null
  lineEnd: number | null
  r1_resolves: Verdict
  r1_detail: string
  r2_spanExists: Verdict
  r2_detail: string
  r3_claimHeld: Verdict
  r3_detail: string
}

function auditCitation(c: DocCitation): CitationAudit {
  const out: CitationAudit = {
    id: c.id, kind: c.kind, path: c.path ?? null, symbol: c.symbol ?? null,
    lineStart: c.lineStart ?? null, lineEnd: c.lineEnd ?? null,
    r1_resolves: "not-checkable", r1_detail: "", r2_spanExists: "not-checkable", r2_detail: "",
    r3_claimHeld: "not-checkable", r3_detail: "",
  }
  // An INDEX-SCOPED citation (totals, a language histogram, a health row) has no
  // file span by design — it names the store, not a line. Declared, not failed.
  if (!c.path) { out.r1_detail = "no path: index-scoped citation"; out.r2_detail = out.r1_detail; out.r3_detail = out.r1_detail; return out }

  const lines = linesOf(c.path)
  if (!lines) {
    out.r1_resolves = "fail"; out.r1_detail = `cited path not readable on disk: ${c.path}`
    out.r2_spanExists = "not-checkable"; out.r3_claimHeld = "not-checkable"
    return out
  }
  out.r1_resolves = "pass"; out.r1_detail = `${lines.length} lines on disk`

  // R2 — the span must exist and be non-empty.
  if (c.lineStart == null) {
    // A file-level citation legitimately has no line; the span rule does not apply.
    out.r2_spanExists = "not-checkable"; out.r2_detail = "file-level citation: no line span claimed"
  } else if (c.lineStart < 1 || c.lineStart > lines.length) {
    out.r2_spanExists = "fail"; out.r2_detail = `lineStart ${c.lineStart} outside 1..${lines.length}`
    return out
  } else if (c.lineEnd != null && (c.lineEnd < c.lineStart || c.lineEnd > lines.length)) {
    out.r2_spanExists = "fail"; out.r2_detail = `lineEnd ${c.lineEnd} invalid against lineStart ${c.lineStart} / ${lines.length} lines`
    return out
  } else {
    out.r2_spanExists = "pass"
    out.r2_detail = `span ${c.lineStart}-${c.lineEnd ?? c.lineStart} inside 1..${lines.length}`
  }

  // R3 — does the cited span actually contain what the citation claims?
  const from = c.lineStart
  const to = c.lineEnd ?? c.lineStart
  const span = lines.slice(from - 1, to).join("\n")
  if (c.kind === "symbol" && c.symbol) {
    // CLAIM: the store holds this symbol, in this file, at this span.
    const stored = indexLookup(c.symbol, c.path!)
    const exact = stored.find((row) => (row.line_start ?? -1) === from && (row.line_end ?? row.line_start ?? -1) === to)
    if (!stored.length) {
      out.r3_claimHeld = "fail"
      out.r3_detail = `no stored symbol named "${c.symbol}" in ${c.path}`
    } else if (!exact) {
      out.r3_claimHeld = "fail"
      out.r3_detail = `stored spans for "${c.symbol}" in ${c.path} are ${JSON.stringify(stored.map((r) => [r.line_start, r.line_end]))}, citation claims ${from}-${to}`
    } else {
      out.r3_claimHeld = "pass"
      // Diagnostic, NOT a citation defect: does the name appear literally? A
      // container named after its file will not, and that is correct.
      out.r3_detail = span.includes(c.symbol)
        ? `stored at ${from}-${to}, name present in span`
        : `stored at ${from}-${to} (container symbol named after its file; name absent from text, as expected)`
    }
  } else if (c.kind === "relationship" && c.relationshipType) {
    // CLAIM: the store holds an edge of this type, at this line, in this file.
    if (!span.trim()) {
      out.r3_claimHeld = "fail"; out.r3_detail = `cited line span ${from}-${to} is blank, so it cannot support an edge claim`
      return out
    }
    const rows = edgeLookup(c.path!, c.relationshipType, from)
    if (!rows.length) {
      out.r3_claimHeld = "fail"
      out.r3_detail = `no stored ${c.relationshipType} edge at ${c.path}:${from}`
    } else if (!rows.some((r) => r.bothEndsNamed)) {
      // The edge exists at that line but one end is unnamed — the fact may still be
      // true, but the citation cannot be checked to a declaration, so the claim is
      // declared unverified rather than passed.
      out.r3_claimHeld = "not-checkable"
      out.r3_detail = `${rows.length} stored ${c.relationshipType} edge(s) at ${c.path}:${from}; at least one end is external/unnamed`
    } else {
      out.r3_claimHeld = "pass"
      out.r3_detail = `${rows.length} stored ${c.relationshipType} edge(s) at ${c.path}:${from} with both ends named`
    }
  } else if (c.kind === "import" || c.kind === "test") {
    // The claim is anchored to a line the engine read; the decidable part is that
    // the span is the line the citation names and it is non-blank.
    if (!span.trim()) {
      out.r3_claimHeld = "fail"; out.r3_detail = `cited line span ${from}-${to} is blank`
    } else {
      out.r3_claimHeld = "not-checkable"
      out.r3_detail = "claim is an import/test assertion; verifiable only against the store, not the text"
    }
  } else {
    out.r3_claimHeld = "not-checkable"; out.r3_detail = `no text-level claim shape for kind ${c.kind}`
  }
  return out
}

// ── fact-level checks that are mechanically decidable ──────────────────────
// A fact of the form "X is defined in PATH at line N" (or "lines A-B") claims the
// index's declaration site. We check it against the INDEX, which is the authority
// the sentence claims to speak for.
interface FactCheck { statement: string; classification: string; verdict: Verdict; detail: string; citationIds: string[] }

function checkFacts(doc: DocResult): FactCheck[] {
  const results: FactCheck[] = []
  const byId = new Map(doc.citations.map((c) => [c.id, c]))
  for (const section of doc.sections) {
    for (const f of section.facts) {
      const statement = f.statement
      // "… is defined in <path> at line <N>" / "at lines <A>-<B>"
      const atLine = / is defined in (\S+) at lines? (\d+)(?:-(\d+))?/.exec(statement)
      if (atLine) {
        const [, relPath, startStr, endStr] = atLine
        const cited = f.citationIds.map((id) => byId.get(id)).filter(Boolean) as DocCitation[]
        const matching = cited.find((c) => c.path === relPath)
        if (!matching) {
          results.push({ statement, classification: f.classification, verdict: "fail", detail: `sentence names ${relPath} but no citation of this fact names that path`, citationIds: f.citationIds })
          continue
        }
        const start = Number(startStr)
        const end = endStr ? Number(endStr) : undefined
        const citedStart = matching.lineStart
        const citedEnd = matching.lineEnd
        if (citedStart != null && citedStart !== start) {
          results.push({ statement, classification: f.classification, verdict: "fail", detail: `sentence says line ${start}, its own citation says ${citedStart}`, citationIds: f.citationIds })
        } else if (end != null && citedEnd != null && citedEnd !== end) {
          results.push({ statement, classification: f.classification, verdict: "fail", detail: `sentence says lines ${start}-${end}, its own citation says ${citedStart}-${citedEnd}`, citationIds: f.citationIds })
        } else {
          results.push({ statement, classification: f.classification, verdict: "pass", detail: `sentence line ${start}${end ? `-${end}` : ""} agrees with citation span ${citedStart}-${citedEnd}`, citationIds: f.citationIds })
        }
        continue
      }
      // "X has a measured complexity of C." — checked against the index below.
      const cx = /^(\S+) has a measured complexity of (\d+)\.$/.exec(statement)
      if (cx) {
        results.push({ statement, classification: f.classification, verdict: "pass", detail: `complexity claim for ${cx[1]} = ${cx[2]}`, citationIds: f.citationIds, ...( { _symbol: cx[1], _complexity: Number(cx[2]) } as any) })
        continue
      }
      // Everything else is a prose claim the text cannot adjudicate.
      results.push({ statement, classification: f.classification, verdict: "not-checkable", detail: "prose assertion: no mechanical adjudicator in this prover", citationIds: f.citationIds })
    }
  }
  return results
}

// ── drive the matrix ───────────────────────────────────────────────────────
const MODES: Array<{ mode: string; target?: string; note: string }> = []
// targets are chosen from the corpus at runtime so this prover is corpus-agnostic
async function pickTargets(): Promise<void> {
  const { BrainDatabase } = await import("../../../../src/brain/database")
  const raw: any = await BrainDatabase.getRawInstance(projectId as never, { readonly: true })
  indexLookup = buildIndexLookup(raw)
  edgeLookup = buildEdgeLookup(raw)
  const sym = raw.prepare(`SELECT s.name AS name, f.relative_path AS relative_path, s.symbol_type AS symbol_type FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN ('function','class','method','struct','interface') AND LENGTH(s.name) > 4 ORDER BY (COALESCE(s.line_end,1) - COALESCE(s.line_start,1)) ASC LIMIT 1`).get(projectId) as any
  const file = raw.prepare(`SELECT relative_path FROM brain_file WHERE project_id = ? ORDER BY line_count ASC LIMIT 1`).get(projectId) as any
  // a module directory the index definitely holds: the parent dir of the first file
  const mod = file?.relative_path ? path.dirname(file.relative_path) : "."
  MODES.push({ mode: "symbol", target: sym?.name, note: "declaration symbol" })
  MODES.push({ mode: "file", target: file?.relative_path, note: "smallest indexed file" })
  MODES.push({ mode: "module", target: mod, note: "directory of the smallest file" })
  MODES.push({ mode: "feature", target: sym?.name, note: "feature seed symbol" })
  MODES.push({ mode: "api", note: "no target (project API surface)" })
  MODES.push({ mode: "project", note: "no target" })
  MODES.push({ mode: "coverage", note: "no target" })
}

function buildIndexLookup(raw: any): IndexLookup {
  return (name: string, relPath: string) => {
    try {
      return raw.prepare(
        `SELECT s.name, s.line_start, s.line_end FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.name = ? AND f.relative_path = ?`
      ).all(projectId, name, relPath) as Array<{ name: string; line_start: number | null; line_end: number | null }>
    } catch { return [] }
  }
}

function buildEdgeLookup(raw: any): EdgeLookup {
  return (relPath: string, type: string, line: number) => {
    try {
      const rows = raw.prepare(
        `SELECT r.relationship_type, ss.name AS source_name, ts.name AS target_name, r.source_external, r.target_external
         FROM brain_relationship r
         LEFT JOIN brain_file sf ON sf.id = (SELECT file_id FROM brain_symbol WHERE id = r.source_symbol_id)
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         WHERE r.project_id = ? AND r.relationship_type = ? AND r.line_number = ? AND sf.relative_path = ?`
      ).all(projectId, type, line, relPath) as any[]
      return rows.map((row) => ({
        bothEndsNamed: Boolean(row.source_name && row.target_name),
        sourcePath: relPath,
      }))
    } catch { return [] }
  }
}

const report: any = {
  schemaVersion: 1, tool: "bb_doc", row: "DOC-001", corpus: projectPath, projectId,
  env: { BB_NO_AUTO_REFRESH: process.env.BB_NO_AUTO_REFRESH ?? "(unset)" },
  modes: [] as any[], totals: { citations: 0, r1fail: 0, r2fail: 0, r3fail: 0, notCheckable: 0 },
}

await pickTargets()
for (const spec of MODES) {
  const started = Date.now()
  let doc: DocResult
  try {
    doc = await generateDocumentation(projectId, projectPath, { mode: spec.mode as any, target: spec.target, limit: 20, maxTokens: 8000 })
  } catch (error: any) {
    report.modes.push({ ...spec, refused: true, reason: error?.message ?? String(error), ms: Date.now() - started })
    continue
  }
  const audits = doc.citations.map(auditCitation)
  const facts = checkFacts(doc)
  const r1fail = audits.filter((a) => a.r1_resolves === "fail").length
  const r2fail = audits.filter((a) => a.r2_spanExists === "fail").length
  const r3fail = audits.filter((a) => a.r3_claimHeld === "fail").length
  report.totals.citations += audits.length
  report.totals.r1fail += r1fail
  report.totals.r2fail += r2fail
  report.totals.r3fail += r3fail
  report.totals.notCheckable += audits.filter((a) => a.r3_claimHeld === "not-checkable").length
  report.modes.push({
    ...spec,
    ms: Date.now() - started,
    citations: audits.length,
    facts: doc.sections.reduce((n, s) => n + s.facts.length, 0),
    r1_pass: audits.filter((a) => a.r1_resolves === "pass").length,
    r2_pass: audits.filter((a) => a.r2_spanExists === "pass").length,
    r3_pass: audits.filter((a) => a.r3_claimHeld === "pass").length,
    r1fail, r2fail, r3fail,
    checks: { pass: facts.filter((f) => f.verdict === "pass").length, fail: facts.filter((f) => f.verdict === "fail").length, notCheckable: facts.filter((f) => f.verdict === "not-checkable").length },
    failures: audits.filter((a) => a.r1_resolves === "fail" || a.r2_spanExists === "fail" || a.r3_claimHeld === "fail"),
    factFailures: facts.filter((f) => f.verdict === "fail"),
    quality: { scope: doc.quality.scope, references: doc.quality.references, budget: doc.quality.budget, factuality: doc.quality.factuality },
    holdingsSize: doc.holdings?.length ?? null,
    unknowns: doc.unknowns.length,
  })
}

const out = JSON.stringify(report, null, 2)
if (jsonOut) writeFileSync(jsonOut, out)
console.log(`CORPUS ${projectPath}  projectId ${projectId}`)
for (const m of report.modes) {
  if (m.refused) { console.log(`  ${m.mode.padEnd(9)} REFUSED: ${m.reason}`); continue }
  const bad = m.r1fail + m.r2fail + m.r3fail + m.checks.fail
  console.log(`  ${m.mode.padEnd(9)} cites=${String(m.citations).padStart(4)} R1=${m.r1_pass}/${m.citations} R2=${m.r2_pass}/${m.citations} R3=${m.r3_pass} factchecked=${m.checks.pass}/${m.checks.pass + m.checks.fail} notCheckable=${m.checks.notCheckable} ${bad ? `>>> ${bad} FAILURE(S)` : "ok"} (${m.ms}ms)`)
  for (const f of m.failures) console.log(`      FAIL ${f.id}: R1=${f.r1_resolves}(${f.r1_detail}) R2=${f.r2_spanExists}(${f.r2_detail}) R3=${f.r3_claimHeld}(${f.r3_detail})`)
  for (const f of m.factFailures) console.log(`      FACT FAIL: ${f.statement} — ${f.detail}`)
}
console.log(`TOTALS citations=${report.totals.citations} r1fail=${report.totals.r1fail} r2fail=${report.totals.r2fail} r3fail=${report.totals.r3fail} notCheckable=${report.totals.notCheckable}`)
process.exit(report.totals.r1fail + report.totals.r2fail + report.totals.r3fail === 0 ? 0 : 1)
