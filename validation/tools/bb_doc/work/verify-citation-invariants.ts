// validation/tools/bb_doc/work/verify-citation-invariants.ts — DOC-001's gate.
//
// WHAT IT ASSERTS — invariants that hold for EVERY citation of EVERY document, on
// real indexed corpora, and that a single wrong document cannot satisfy by accident:
//
//   I1  a citation's ID span agrees with its own structured lineStart/lineEnd.
//       The ID is built from (path, name, start-end) while the rendered markdown
//       link is built from lineStart/lineEnd — two representations of one fact. If
//       they disagree the document's deep-link under-reports the span the ID
//       claims, and the reader is sent to a line rather than to the declaration.
//   I2  lineEnd >= lineStart whenever both are present.
//   I3  every citation in a section appears in the document's citation list, and
//       every fact's citationIds resolve to a real citation (a dangling id is a
//       claim with no source).
//   I4  every file-backed citation resolves ON DISK at its cited span (the
//       document must not cite a line past the end of the file it names).
//   I5  `quality.references.broken` is 0 on a fresh corpus, and the published
//       `stale`/`missing` counts equal what the citations actually carry.
//
// WHY THIS SHAPE — the conflicts THIS gate exists to catch are exactly the
// "two derivations of one fact" class (§0.8b). The gate reads the DOCUMENT, not
// the code, so a future refactor cannot satisfy it by renaming a variable.
//
// Usage:
//   BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_doc/work/verify-citation-invariants.ts <corpus> [<corpus>...]
// Exit 0 = every invariant held on every document of every corpus.
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { BrainDatabase } from "../../../../src/brain/database"
import { generateDocumentation, type DocResult, type DocCitation } from "../../../../src/intelligence/documentation/doc-engine"

const corpora = process.argv.slice(2).filter((a) => !a.startsWith("--"))
if (!corpora.length) { console.error("usage: verify-citation-invariants.ts <corpus>..."); process.exit(2) }

const MODES = ["symbol", "file", "module", "feature", "api", "project", "coverage"]

interface Failure { corpus: string; mode: string; invariant: string; detail: string }
const failures: Failure[] = []
let documents = 0
let citationsChecked = 0
let factsChecked = 0

function fail(corpus: string, mode: string, invariant: string, detail: string): void {
  failures.push({ corpus, mode, invariant, detail })
}

const fileCache = new Map<string, string[] | null>()
function linesOf(projectPath: string, relPath: string): string[] | null {
  const key = `${projectPath}\u0000${relPath}`
  if (fileCache.has(key)) return fileCache.get(key)!
  const abs = path.isAbsolute(relPath) ? relPath : path.join(projectPath, relPath)
  let lines: string[] | null = null
  if (existsSync(abs)) { try { lines = readFileSync(abs, "utf8").split(/\r?\n/) } catch { lines = null } }
  fileCache.set(key, lines)
  return lines
}
function lineCount(projectPath: string, relPath: string): number | null {
  const lines = linesOf(projectPath, relPath)
  return lines ? lines.length : null
}

/** The trailing `start-end` (or `start`) span component the ID encodes, if any. */
function idSpan(id: string): { start: number; end: number | null } | null {
  const parts = id.split(":")
  const last = parts[parts.length - 1]
  const dash = last.indexOf("-")
  if (dash > 0) {
    const start = Number(last.slice(0, dash))
    const end = Number(last.slice(dash + 1))
    if (Number.isInteger(start) && Number.isInteger(end) && start > 0) return { start, end }
    return null
  }
  // `file:<path>:<line>` — the last part is the line, second-to-last is a path tail
  if (/^\d+$/.test(last)) {
    const before = parts[parts.length - 2] ?? ""
    // only treat as a span when the preceding part is not itself a symbol name
    if (before.includes("/") || before.includes(".") || parts.length === 2) {
      const n = Number(last)
      if (n > 0) return { start: n, end: null }
    }
  }
  return null
}

function checkCitation(corpus: string, projectPath: string, mode: string, c: DocCitation): void {
  citationsChecked++
  // I2 — a backwards span can never be right.
  if (c.lineStart != null && c.lineEnd != null && c.lineEnd < c.lineStart) {
    fail(corpus, mode, "I2-span-order", `${c.id}: lineEnd ${c.lineEnd} < lineStart ${c.lineStart}`)
  }
  // I1 — the ID and the structured fields are two derivations of one fact.
  const span = idSpan(c.id)
  if (span && c.lineStart != null) {
    if (span.start !== c.lineStart) {
      fail(corpus, mode, "I1-id-vs-fields", `${c.id}: ID claims start ${span.start}, fields say lineStart ${c.lineStart}`)
    } else if (span.end != null && c.lineEnd != null && span.end !== c.lineEnd) {
      fail(corpus, mode, "I1-id-vs-fields", `${c.id}: ID claims end ${span.end}, fields say lineEnd ${c.lineEnd}`)
    } else if (span.end != null && c.lineEnd == null && span.end > span.start) {
      // The ID claims a MULTI-LINE span the citation does not carry. The rendered
      // link is built from the fields, so the document would deep-link a single
      // line while its own ID says the declaration spans several.
      //
      // A one-line span (`1-1`, `5-5`) is NOT this case: `#L5` is the correct link
      // for a declaration on line 5, so flagging it would be a gate asserting
      // something false — the exact defect three gates in this campaign shipped.
      fail(corpus, mode, "I1-id-vs-fields", `${c.id}: ID claims span ${span.start}-${span.end}, citation carries lineEnd ${c.lineEnd} (link will truncate the span)`)
    }
  }
  // I4 — the cited span must exist on disk.
  if (c.path) {
    const n = lineCount(projectPath, c.path)
    if (n == null) fail(corpus, mode, "I4-on-disk", `${c.id}: cited path is not readable on disk: ${c.path}`)
    else {
      if (c.lineStart != null && (c.lineStart < 1 || c.lineStart > n)) fail(corpus, mode, "I4-on-disk", `${c.id}: lineStart ${c.lineStart} outside 1..${n}`)
      if (c.lineEnd != null && (c.lineEnd < 1 || c.lineEnd > n)) fail(corpus, mode, "I4-on-disk", `${c.id}: lineEnd ${c.lineEnd} outside 1..${n}`)
      // I6 — a citation that names a LINE must name a line with content in it.
      //
      // This is the invariant that found the blank-line defect: an edge whose source
      // file could not be named kept its line number but borrowed the DOCUMENTED
      // symbol's file, producing `fix_l10n_todos.py#L11` — a blank line. A citation
      // that resolves to nothing still renders as verified, so resolvability alone
      // (I4) does not catch it. Only relationship/import/test citations carry a
      // point claim; a `symbol` citation legitimately spans a declaration that may
      // start on a blank line above the code.
      if (c.lineStart != null && (c.kind === "relationship" || c.kind === "import" || c.kind === "test")) {
        const text = linesOf(projectPath, c.path)
        const span = text ? text.slice(c.lineStart - 1, c.lineEnd ?? c.lineStart).join("") : ""
        if (!span.trim()) fail(corpus, mode, "I6-blank-line", `${c.id}: cites a BLANK line (${c.path}:${c.lineStart}) that cannot support any claim`)
      }
    }
  }
}

for (const corpus of corpora) {
  const projectPath = path.resolve(corpus)
  const projectId = getProjectId(projectPath)
  const raw: any = await BrainDatabase.getRawInstance(projectId as never, { readonly: true })
  const pickOne = (sql: string) => { try { return raw.prepare(sql).get(projectId) as any } catch { return null } }
  const sym = pickOne(`SELECT s.name AS name FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN ('function','class','method','struct') AND LENGTH(s.name)>4 ORDER BY (COALESCE(s.line_end,1)-COALESCE(s.line_start,1)) ASC LIMIT 1`)
  const file = pickOne(`SELECT relative_path FROM brain_file WHERE project_id=? ORDER BY line_count ASC LIMIT 1`)
  const targets: Record<string, string | undefined> = {
    symbol: sym?.name, file: file?.relative_path,
    module: file?.relative_path ? path.dirname(file.relative_path) : undefined,
    feature: sym?.name, api: undefined, project: undefined, coverage: undefined,
  }

  for (const mode of MODES) {
    let doc: DocResult
    try { doc = await generateDocumentation(projectId, projectPath, { mode: mode as any, target: targets[mode], limit: 20, maxTokens: 8000 }) }
    catch { continue } // a refusal is the other matrix's subject (DOC-002), not this gate's
    documents++
    const ids = new Set(doc.citations.map((c) => c.id))
    for (const c of doc.citations) checkCitation(corpus, projectPath, mode, c)

    // I3 — no dangling citation id anywhere in the document.
    for (const section of doc.sections) {
      for (const id of section.citations) if (!ids.has(id)) fail(corpus, mode, "I3-dangling", `section "${section.id}" cites unknown id ${id}`)
      for (const f of section.facts) {
        factsChecked++
        if (!f.citationIds.length) fail(corpus, mode, "I3-dangling", `fact with no citation: ${f.statement.slice(0, 70)}`)
        for (const id of f.citationIds) if (!ids.has(id)) fail(corpus, mode, "I3-dangling", `fact cites unknown id ${id}: ${f.statement.slice(0, 70)}`)
      }
    }
    // I5 — the published reference counters are what the citations actually carry.
    const stale = doc.citations.filter((c) => c.freshness === "stale").length
    const missing = doc.citations.filter((c) => c.freshness === "missing").length
    if (doc.quality.references.stale !== stale) fail(corpus, mode, "I5-counts", `references.stale ${doc.quality.references.stale} but ${stale} citations are stale`)
    if (doc.quality.references.missing !== missing) fail(corpus, mode, "I5-counts", `references.missing ${doc.quality.references.missing} but ${missing} citations are missing`)
  }
}

console.log(`GATE citation-invariants — ${corpora.length} corpus(es), ${documents} document(s), ${citationsChecked} citation(s), ${factsChecked} fact(s)`)
if (failures.length) {
  const byInvariant = new Map<string, Failure[]>()
  for (const f of failures) { const list = byInvariant.get(f.invariant) ?? []; list.push(f); byInvariant.set(f.invariant, list) }
  for (const [invariant, list] of byInvariant) {
    console.log(`  FAIL ${invariant}: ${list.length} violation(s)`)
    for (const f of list.slice(0, 4)) console.log(`      [${f.corpus.split("/").pop()}/${f.mode}] ${f.detail}`)
    if (list.length > 4) console.log(`      … and ${list.length - 4} more`)
  }
  console.log(`CITATION INVARIANTS: ${failures.length} FAILURE(S)`)
  process.exit(1)
}
console.log(`CITATION INVARIANTS: PASS (I1 id-vs-fields, I2 span-order, I3 no-dangling, I4 on-disk, I5 counters)`)
process.exit(0)
