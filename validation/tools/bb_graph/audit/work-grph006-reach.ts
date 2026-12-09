// Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS — the GRPH-006 REACH prover. It answers the one question
//   the row turned on before it could be closed:
//
//     do rows with an EMPTY `evidence_class` actually reach a `bb_graph` answer?
//
//   The store has 231,242 rows whose class is NULL/empty. 231,173 of them are
//   `contains` (99.97%). `contains` IS in DEFAULT_REL_TYPES, so "it is only
//   contains, it never reaches an answer" would be FALSE by inspection of the
//   default filter alone — the kind is not filtered out. So reach has to be
//   MEASURED, not assumed, and the measure that matters is whether the row's
//   two endpoints are real symbols a traversal can walk between.
//
// WHICH TOOL IT SERVES — bb_graph (read).
// Run: BB_NO_AUTO_REFRESH=1 GRPH_PROJECT_DIR=<dir> npx tsx <this>
//   Exit 0 = measurement recorded (this prover asserts nothing about policy).
import { getProjectId } from "../../../../src/util/project-id"
import { BrainDatabase } from "../../../../src/brain/database"

const DIR = process.env.GRPH_PROJECT_DIR ?? process.cwd()

async function main(): Promise<number> {
  const projectId = getProjectId(DIR) as any
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const q = (s: string, ...a: any[]) => raw.prepare(s).all(...a) as any[]

  console.log("== empty-class rows by kind (the population) ==")
  for (const r of q(
    `SELECT relationship_type t, COUNT(*) n FROM brain_relationship
      WHERE project_id=? AND (evidence_class IS NULL OR evidence_class='')
      GROUP BY 1 ORDER BY 2 DESC`, projectId)) {
    console.log(`  ${r.t.padEnd(14)} ${String(r.n).padStart(8)}`)
  }

  console.log("\n== do the endpoints RESOLVE to symbols a walk can traverse? ==")
  const out: Record<string, any> = {}
  for (const t of ["contains", "calls", "uses", "imports"]) {
    const r = q(
      `SELECT COUNT(*) n FROM brain_relationship r
         JOIN brain_symbol a ON a.id=r.source_symbol_id AND a.project_id=r.project_id
         JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
        WHERE r.project_id=? AND r.relationship_type=?
          AND (r.evidence_class IS NULL OR r.evidence_class='')`, projectId, t)[0]
    out[t] = r.n
    console.log(`  ${t.padEnd(10)} resolvable = ${r.n}`)
  }

  console.log("\n== sample empty-class `contains` (parent -> member) ==")
  for (const r of q(
    `SELECT a.name an, b.name bn, a.file_path af FROM brain_relationship r
       JOIN brain_symbol a ON a.id=r.source_symbol_id AND a.project_id=r.project_id
       JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
      WHERE r.project_id=? AND r.relationship_type='contains'
        AND (r.evidence_class IS NULL OR r.evidence_class='') LIMIT 5`, projectId)) {
    console.log(`  ${r.an} --contains--> ${r.bn}  | ${(r.af ?? "").slice(-46)}`)
  }

  console.log("\n== sample empty-class `calls` (these DO reach callers/callees) ==")
  for (const r of q(
    `SELECT a.name an, b.name bn, a.file_path af FROM brain_relationship r
       JOIN brain_symbol a ON a.id=r.source_symbol_id AND a.project_id=r.project_id
       JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
      WHERE r.project_id=? AND r.relationship_type='calls'
        AND (r.evidence_class IS NULL OR r.evidence_class='') LIMIT 8`, projectId)) {
    console.log(`  ${r.an} --calls--> ${r.bn}  | ${(r.af ?? "").slice(-46)}`)
  }

  console.log("\n== what tier does the SHARED ladder give an empty-class row? ==")
  const { classifyTier } = await import("../../../../src/lsp/evidence_tier")
  for (const t of ["contains", "calls", "uses", "imports"]) {
    const tier = classifyTier({ relationshipType: t, confidence: 0.8, evidenceClass: null } as any)
    console.log(`  ${t.padEnd(10)} evidenceClass=null -> ${tier}`)
  }
  return 0
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })
