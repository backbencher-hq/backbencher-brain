// validation/tools/bb_cross_language/work/prove-boundary-face-change.mjs
//
// STEP 2 of the lead's request: did the boundary fix change what a caller SEES?
//
// The commit replaced a RAW-LABEL comparison (`sf.language <> tf.language`) with
// the engine's FAMILY-AWARE rule, and replaced the per-call project-wide scan with
// the phase record's census. That is a behaviour change, so this probe measures it
// on a fixture this file owns, where every number is known by construction:
//
//   flagA  python -> javascript, UNFLAGGED   a REAL language-family boundary
//   flagB  tsx    -> typescript, UNFLAGGED   NOT a boundary (same family)
//   flagC  javascript -> python, FLAGGED     a real boundary WITH a mechanism
//   quiet  no edges at all                   the absence case
//
// Ground truth is the fixture definition, never the tool or the SQL under test.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/prove-boundary-face-change.mjs
import { mkdirSync, mkdtempSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const DATA = mkdtempSync(join(tmpdir(), "xlng-face-"))
process.env.BB_DATA_DIR = DATA
process.env.BB_NO_AUTO_REFRESH = "1"

const P = "facea000000000000000000000000000000000"
mkdirSync(join(DATA, "projects", P), { recursive: true })

const { BrainDatabase } = await import(join(ROOT, "src", "brain", "database.ts"))
const { handler } = await import(join(ROOT, "src", "mcp", "tools", "bb_cross_language", "handler.ts"))
const { symbolBoundaryGap } = await import(join(ROOT, "src", "lsp", "cross_language_hover.ts"))

const raw = await BrainDatabase.getRawInstance(P)

const file = (id, relative, language) =>
  raw.prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
    .run(id, P, `/f/${relative}`, relative, language, `h-${id}`)
const sym = (id, fileId, name) =>
  raw.prepare("INSERT OR REPLACE INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, byte_start, byte_end, gravity_score, owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, P, fileId, name, "function", 1, 1, 0, 10, 1, null)
const rel = (id, src, tgt, cross, bridge) =>
  raw.prepare("INSERT OR REPLACE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, relationship_type, confidence, is_cross_language, bridge_mechanism, metadata) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, P, src, tgt, "calls", 0.5, cross, bridge, JSON.stringify({ line: 7 }))

// ── the fixture ─────────────────────────────────────────────────────────────
file("f-py", "connector.py", "python")
file("f-js", "widget.js", "javascript")
file("f-tsx", "Widget.tsx", "tsx")
file("f-ts", "Widget.ts", "typescript")
file("f-quiet", "quiet.py", "python")

sym("s-py", "f-py", "Connector")
sym("s-js", "f-js", "widget")
sym("s-tsx", "f-tsx", "Widget")
sym("s-ts", "f-ts", "WidgetImpl")
sym("s-quiet", "f-quiet", "quietSymbol")

rel("r-flagA", "s-py", "s-js", 0, null) // REAL boundary, unflagged
rel("r-flagB", "s-tsx", "s-ts", 0, null) // same family, NOT a boundary
rel("r-flagC", "s-js", "s-py", 1, "ffi") // real boundary, flagged (has a mechanism)

// THE PHASE RECORD. The project-wide arm no longer scans the relationship table;
// it reads the census the phase recorded, so the fixture must carry one or that arm
// answers `null` (correctly — "not established"). Seeding it exercises the whole
// path and lets the before/after project count be compared on the same fixture.
//
// The census is written by the REAL producer so the record's shape cannot drift
// from what the reader expects.
const { writeCrossLanguagePhaseOutcome } = await import(join(ROOT, "src", "ast", "cross-language-evidence.ts"))
writeCrossLanguagePhaseOutcome(raw, P, {
  scanned: 3,
  marked: { "import-path": 0, "include-chain": 0, ffi: 1, subprocess: 0, "http-contract": 0, "generated-code": 0 },
  cleared: 0,
  totalFlagged: 1,
  // GROUND TRUTH: 2 edges have different FAMILY labels (python->javascript), the
  // tsx->ts edge is same-family and is NOT a language conflict.
  languageConflicts: 2,
  scoped: false,
  derived: { counts: { "generated-code": 0, subprocess: 0, ffi: 0, "http-contract": 0 }, examined: { "generated-code": 0, subprocess: 0, ffi: 0, "http-contract": 0 }, unavailableReasons: {} },
  unavailableReasons: {},
  chainDepthExhausted: 0,
})

// ── the OLD rules, transcribed verbatim from the pre-fix handler ────────────
const oldSymbolCount = (name) =>
  raw
    .prepare(
      `WITH copies(id) AS (SELECT id FROM brain_symbol WHERE project_id = ? AND name = ?)
       SELECT COUNT(*) AS c FROM (
         SELECT r.id FROM brain_relationship r
           JOIN copies c ON c.id = r.source_symbol_id
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
           JOIN brain_file tf ON tf.id = ts.file_id
          WHERE COALESCE(r.is_cross_language,0) = 0 AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language
         UNION
         SELECT r.id FROM brain_relationship r
           JOIN copies c ON c.id = r.target_symbol_id
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
           JOIN brain_file tf ON tf.id = ts.file_id
          WHERE COALESCE(r.is_cross_language,0) = 0 AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language
       )`,
    )
    .get(P, name).c

const oldProjectCount = () =>
  raw
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ? AND COALESCE(r.is_cross_language,0) = 0
          AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language <> tf.language`,
    )
    .get(P).c

// ── ask the REAL handler ────────────────────────────────────────────────────
const ask = async (symbol) => {
  const res = await handler({ symbol }, { projectId: P })
  return JSON.parse(res.content[0].text)
}

const connector = await ask("Connector")
const widget = await ask("Widget")
const quiet = await ask("quietSymbol")

console.log("fixture ground truth:")
console.log("  flagA python->javascript unflagged = REAL boundary")
console.log("  flagB tsx->typescript unflagged    = NOT a boundary (same family)")
console.log("  flagC javascript->python flagged   = REAL boundary with a mechanism\n")

const rows = []
for (const [label, ans] of [["Connector", connector], ["Widget", widget], ["quietSymbol", quiet]]) {
  rows.push({
    symbol: label,
    OLD_symbol_rawLabel: oldSymbolCount(label),
    NEW_symbol_familyAware: ans.unmechanisedBoundaryEdges,
    OLD_project_rawLabel: oldProjectCount(),
    NEW_project_reported: ans.projectBoundaryEdges,
    projectBoundarySource: (ans.projectBoundarySource ?? "").slice(0, 60),
    factCount: ans.factCount,
    absence: ans.absence ? ans.absence.reason : null,
  })
}
console.table(rows)

let checks = 0
let passed = 0
const failures = []
const check = (label, ok, detail = "") => {
  checks++
  if (ok) passed++
  else failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
}

// BEFORE/AFTER on a symbol that genuinely HAS a boundary.
check("Connector: the OLD raw-label rule counted the real boundary (control)", oldSymbolCount("Connector") === 1, `old=${oldSymbolCount("Connector")}`)
check("Connector: the NEW family-aware rule still counts the real boundary", connector.unmechanisedBoundaryEdges === 1, `new=${connector.unmechanisedBoundaryEdges}`)
check("Connector: the boundary is surfaced with its explanation", typeof connector.boundaryGapNote === "string" && connector.boundaryGapNote.length > 0)

// The FALSE boundary the old rule invented.
check("Widget: the OLD raw-label rule counted a tsx->ts NEXT-DOOR edge as a boundary", oldSymbolCount("Widget") === 1, `old=${oldSymbolCount("Widget")}`)
check("Widget: the NEW family-aware rule does NOT (tsx IS typescript)", widget.unmechanisedBoundaryEdges === 0, `new=${widget.unmechanisedBoundaryEdges}`)
// THE PROJECT-WIDE FACE CHANGE, now on a real number: the old raw-label arm
// invented 2 boundaries (python->js and tsx->ts). The family-aware census counts
// 2 family conflicts, of which 1 carries a mechanism, so 1 is UNFLAGGED.
check("project arm: the OLD raw-label scan reported 2", oldProjectCount() === 2, `old=${oldProjectCount()}`)
check("project arm: the NEW family-aware denominator reports 2 conflicts minus 1 flagged = 1", connector.projectBoundaryEdges === 1, `new=${connector.projectBoundaryEdges}`)
check("project arm: the source of the denominator is declared, not a bare number", /phase record/i.test(String(connector.projectBoundarySource)), String(connector.projectBoundarySource).slice(0, 70))

// THE ABSENCE CASE: no boundaries at all must declare absence, not a bare zero.
check("quietSymbol: declares absence rather than reporting zero boundaries", quiet.declaredAbsent === true && quiet.absence?.reason === "no-stored-rows", JSON.stringify(quiet.absence))
check("quietSymbol: unmechanisedBoundaryEdges is a measured 0, not null", quiet.unmechanisedBoundaryEdges === 0, `unmechanised=${quiet.unmechanisedBoundaryEdges}`)
check("quietSymbol: the absence object is present even with zero boundaries", quiet.absence !== null && typeof quiet.absence === "object")
check("quietSymbol: no facts and no boundary note claiming a boundary exists", quiet.factCount === 0 && quiet.unmechanisedBoundaryEdges === 0)

// The engine's own answer must agree with the handler's (one definition, no drift).
const engineConnector = symbolBoundaryGap(raw, P, "Connector")?.unmechanisedBoundaryEdges
const engineWidget = symbolBoundaryGap(raw, P, "Widget")?.unmechanisedBoundaryEdges
check("the engine and the handler agree on Connector (one definition, no second rule)", engineConnector === connector.unmechanisedBoundaryEdges, `engine=${engineConnector} handler=${connector.unmechanisedBoundaryEdges}`)
check("the engine and the handler agree on Widget", engineWidget === widget.unmechanisedBoundaryEdges, `engine=${engineWidget} handler=${widget.unmechanisedBoundaryEdges}`)

console.log(`\nBOUNDARY FACE CHANGE: ${passed}/${checks} checks passed, ${failures.length} failed`)
for (const f of failures) console.log(`  FAIL: ${f}`)

await BrainDatabase.closeAll?.()
rmSync(DATA, { recursive: true, force: true })
process.exit(failures.length === 0 ? 0 : 1)
