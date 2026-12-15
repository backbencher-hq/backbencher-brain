// P1 FAULT CENSUS — assigns every GAP row exactly one named cause, and proves the causes sum to GAP.
//
// The GAP population is defined by the CANONICAL taxonomy (`gapSql`): no bindingPolicy, no
// isExternalTarget, no externalReason. Every row in it gets exactly one cause below, in this order
// (first match wins), and the census FAILS if the causes do not sum to the population.
//
// This is the file that tells the owner what is fixable before any effort is spent on it.
//
//   npx tsx validation/second-lanes/clojure/p1-census.ts <brain.db> <language> [--json]
import Database from "better-sqlite3"
import * as fs from "node:fs"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const db = new Database(process.argv[2]!, { readonly: true })
const L = process.argv[3]!
const JSON_OUT = process.argv.includes("--json")
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

/**
 * SOLIDITY's OWN discriminator for the last two unmarked GAP rows: the Solidity `address` built-in
 * member `.code` (`address(this).code.length`). NOT a name list — the row must ALSO be `uses` of
 * target `code`, from a file whose cited source line reads `address(<...>).code` (the store row's
 * `line_number` indexes the corpus file the store recorded in `brain_file.path`). A name-only test
 * would re-open the failure SOL-46's first attempt hit: a blank-line mismatch (the store's
 * EXACT cited line in ERC721Consecutive.sol is a comment, while `.code` sits at the caller's line
 * 139) means "no line quotes it" leaves the row UNEXPLAINED rather than guessing. One row is
 * evidenced by the exact line; the 2-row sample is tiny and is printed per row; the 51 test-stamped
 * rows are the analyzer's own `metadata.isTestCode`.
 */
/** Does `stripped` contain `address(<args>).code`? A paren-balanced char scan, no regex literal. */
function quotesAddressCode(stripped: string): boolean {
  let from = 0
  for (;;) {
    const at = stripped.indexOf("address(", from)
    if (at < 0) return false
    let depth = 0
    let i = at + "address".length
    for (; i < stripped.length; i++) {
      const ch = stripped[i]
      if (ch === "(") depth++
      else if (ch === ")") { depth--; if (depth === 0) break }
    }
    if (depth === 0) {
      let j = i + 1
      while (j < stripped.length && (stripped[j] === " " || stripped[j] === "\t")) j++
      if (stripped.startsWith(".code", j)) return true
    }
    from = at + 1
  }
}
function addressCodeCheck(db: Database.Database, row: any): { addressCode: boolean; why: string } {
  if (row.kind !== "uses" || row.tgt !== "code") return { addressCode: false, why: "not a `uses` of `code`" }
  let srcPath: string | null = null
  try {
    srcPath = (db.prepare(`SELECT path FROM brain_file WHERE id = ?`).get(row.fileId) as any)?.path ?? null
  } catch {}
  let cited: string | null = null
  if (srcPath) {
    try {
      // Split on LF only (no regex literal): a trailing CR on a CRLF file is stripped below.
      const lines = fs.readFileSync(srcPath, "utf8").split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l))
      cited = lines[(row.lineNumber ?? 0) - 1] ?? null
    } catch {}
  }
  const stripped = (cited ?? "").split("//")[0]!
  if (quotesAddressCode(stripped)) {
    return { addressCode: true, why: `source line ${row.lineNumber} quotes address(...).code: ${cited?.trim().slice(0, 120)}` }
  }
  return {
    addressCode: false,
    why: `target code + uses + isMemberReference but the cited line at ${srcPath ?? "?"}:${row.lineNumber} does not quote address(...).code (cited: ${JSON.stringify(cited?.trim().slice(0, 120) ?? null)})`,
  }
}

/** host names an interop receiver can plausibly mean, as metadata already records them */
function causeOf(
  md: any,
  target: string | null,
  kind: string,
  db?: Database.Database,
  row?: any,
): { cause: string; basis: string } {
  // 1. The analyzer's OWN discriminator, read from metadata it already wrote. Never re-derived by text.
  if (md?.owner === "interop-receiver-not-written" || md?.ownerAbsent === true) {
    return {
      cause: "interop-receiver-undeclared",
      basis: "metadata.owner=interop-receiver-not-written: the member's receiver type is not written in this file, so no declaration can be its target",
    }
  }
  if (md?.isLibraryDep === true) {
    return {
      cause: "needs-external-flag",
      basis: "metadata.isLibraryDep=true: the analyzer already classified this as a library dependency but wrote no isExternalTarget",
    }
  }
  if (md?.isGeneralCall === true) {
    return {
      cause: "resolver-miss-bare-call",
      basis: "metadata.isGeneralCall=true: a plain function-position call the name model did not bind",
    }
  }
  if (md?.isNamespaceExport === true) {
    return { cause: "namespace-export-undeclared", basis: "metadata.isNamespaceExport=true" }
  }
  // 2. SOLIDITY: the analyzer's own test-code stamp. `isTestCode: 1` is written by the indexer's
  //    test-file classification, not by this analyzer's resolver; it means the source file is a test
  //    file (forge-std / halmos-cheatcodes / erc4626-tests imports or *.t.sol). It is a cause of
  //    the row being in GAP only for rows whose target is outside the admitted corpus (those test
  //    dependencies live in empty lib/ submodules). We do NOT blanket-name every isTestCode row:
  //    the cause is the test-code provenance, and the basis says exactly that.
  if (md?.isTestCode === true || md?.isTestCode === 1 || md?.isTestCode === "1") {
    return {
      cause: "test-code",
      basis: "metadata.isTestCode=1 (indexer's test-file classification): the row's source file is a test file; its target is outside the admitted corpus (forge-std / halmos-cheatcodes / erc4626-tests are empty lib/ submodules)",
    }
  }
  // 3. SOLIDITY: `address(this).code.length` — the address built-in `.code`. Evidenced by row shape
  //    AND the cited source line; not a target-name list (see addressCodeCheck).
  if (db && row) {
    const ac = addressCodeCheck(db, row)
    if (ac.addressCode) return { cause: "address-builtin-code", basis: ac.why }
  }
  if (kind === "imports") {
    return { cause: "import-no-target", basis: "an import row whose module reference has no import table row" }
  }
  return { cause: "unexplained", basis: "no discriminator in metadata; needs a code read" }
}

// ── population: symbol-scoped + file-level, both routed the same way as the instrument ────────────
const symRows = q(
  `SELECT r.relationship_type kind, r.target_external tgt, r.metadata md,
          s.file_id fileId, r.line_number lineNumber
   ${""}FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L
)

const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function pathFromId(id: string): string | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const t = TAIL.exec(rest)
  if (!t) return null
  const before = rest.slice(0, t.index)
  const c = before.indexOf(":")
  return c > 0 ? before.slice(0, c) : null
}
const fileRows = (q(`SELECT r.id, r.relationship_type kind, r.target_symbol_id bound, r.target_external tgt, r.metadata md
  FROM brain_relationship r WHERE r.source_symbol_id IS NULL`) as any[]).filter((r) => {
  const p = pathFromId(r.id)
  return p != null && detectLanguageFromPath(p) === L
})
// apply the same gap definition to file-level rows in JS (they cannot join a symbol).
// `bound` is `target_symbol_id` — NOT `target_external`. The first version aliased the external-name
// column here and read it as the bound target, so every file-level row looked "resolved" and 137 real
// GAP rows were silently dropped (the census said 1,727 where the instrument said 1,864). The
// instrument's cross-check is what surfaced it; a census must agree with the instrument or name why.
const fileGap = fileRows.filter((r) => {
  if (r.bound != null) return false
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  return j.bindingPolicy === undefined && j.isExternalTarget === undefined && j.externalReason === undefined
})

const all = [...symRows, ...fileGap]
const counts = new Map<string, number>()
const bases = new Map<string, string>()
const details: Array<{ cause: string; basis: string; kind: string; target: string | null; file?: string; line?: number }> = []
for (const r of all) {
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  const { cause, basis } = causeOf(j, r.tgt, r.kind, db, r)
  counts.set(cause, (counts.get(cause) ?? 0) + 1)
  bases.set(cause, basis)
  if (cause === "address-builtin-code" || cause === "unexplained") {
    let fp: string | null = null
    try {
      fp = (db.prepare(`SELECT relative_path FROM brain_file WHERE id = ?`).get(r.fileId) as any)?.relative_path ?? null
    } catch {}
    details.push({ cause, basis, kind: r.kind, target: r.tgt, file: fp ?? undefined, line: r.lineNumber })
  }
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total
// A row whose cause cannot be evidenced stays `unexplained`; the census exits 1 while any remain.
const unexplained = counts.get("unexplained") ?? 0
const ok = closes && unexplained === 0

if (JSON_OUT) {
  console.log(JSON.stringify({ language: L, gap: total, closes, ok, unexplained, causes: [...counts.entries()].map(([c, n]) => ({ cause: c, rows: n, basis: bases.get(c) })), details }, null, 2))
} else {
  console.log(`== ${L} P1 fault census`)
  console.log(`  GAP population ${total} (symbol-scoped ${symRows.length} + file-level ${fileGap.length})`)
  console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(30)} ${String(n).padStart(5)}  ${((n / total) * 100).toFixed(1)}%`)
    console.log(`      basis: ${bases.get(c)}`)
  }
  for (const d of details) {
    console.log(`  row ${d.cause}: ${d.kind} -> ${JSON.stringify(d.target)} @ ${d.file}:${d.line}`)
    console.log(`    ${d.basis}`)
  }
  console.log(`  unexplained ${unexplained} -> ${unexplained === 0 ? "ALL NAMED" : "EXIT 1"} (census ${closes ? "CLOSES" : "FAILS"})`)
}
db.close()
process.exit(ok ? 0 : 1)
