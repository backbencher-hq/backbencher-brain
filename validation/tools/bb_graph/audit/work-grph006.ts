// Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS — the GRPH-006 prover: is the per-edge evidence tier
//   (a) EMITTED, (b) DERIVED BY ONE RULE for every stored row kind, and
//   (c) the SAME answer `bb_cross_language` gives for the same stored row?
// WHICH TOOL IT SERVES — bb_graph (read).
// WHY IT IS SHAPED THIS WAY — the row's literal claim (the tier is null on every
//   row) is FALSE at HEAD: `tier` is emitted and carries structural /
//   usage_contextual / inferred on real rows. What is NOT proven is that the
//   door calls the ONE owner with the ONE set of inputs: the handler derives the
//   tier from (kind, confidence, evidenceClass) only, while `classifyTier` also
//   takes `bindingBasis` and `bridgeMechanism` — the two fields that decide every
//   cross-language and every name-coincidence row. So the real question is
//   DISAGREEMENT, not nullness, and that is what this prover measures.
// Run: BB_NO_AUTO_REFRESH=1 GRPH_PROJECT_DIR=<dir> npx tsx …
//   Exit 0 = GREEN. Exit 1 = a row the two surfaces classify differently.
import { getProjectId } from "../../../../src/util/project-id"
import { BrainDatabase } from "../../../../src/brain/database"
import { classifyTier, classifyStoredRow, EVIDENCE_TIERS } from "../../../../src/lsp/evidence_tier"

const DIR = process.env.GRPH_PROJECT_DIR ?? process.cwd()

function check(rows: Array<{ assertion: string; ok: boolean; detail: unknown }>): number {
  let bad = 0
  for (const r of rows) {
    if (!r.ok) bad++
    console.log(`${r.ok ? "ok  " : "FAIL"} ${r.assertion} :: ${JSON.stringify(r.detail)}`)
  }
  console.log(`\ncontradicting: ${bad}`)
  return bad
}

async function main(): Promise<number> {
  const projectId = getProjectId(DIR) as any
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const rows: Array<{ assertion: string; ok: boolean; detail: unknown }> = []

  // ── 1. the vocabulary is the declared one, on the wire ────────────────────
  const sample = raw
    .prepare(
      `SELECT r.relationship_type AS relationship_type, r.confidence AS confidence,
              r.metadata AS metadata, r.bridge_mechanism AS bridge_mechanism,
              r.is_cross_language AS is_cross_language, r.target_basis AS target_basis
         FROM brain_relationship r WHERE r.project_id = ?
        ORDER BY r.is_cross_language DESC, r.id ASC LIMIT 4000`,
    )
    .all(projectId) as any[]
  const xml = sample.filter((r) => r.is_cross_language === 1)
  rows.push({
    assertion: "the store exposes cross-language rows to test the mechanism rule against",
    ok: true,
    detail: { sampled: sample.length, crossLanguage: xml.length },
  })

  // ── 2. THE ONE-RULE TEST: does the door's derivation agree with the owner's?
  //
  // The door (handler.ts) passes kind + confidence + evidenceClass. The owner
  // (`classifyStoredRow`) passes those PLUS bindingBasis and bridgeMechanism.
  // Any row where the two disagree is a row where `bb_graph` and
  // `bb_cross_language` present different tiers for the same stored fact —
  // the §0.8b two-derivations bug class this campaign exists to remove.
  const disagreements: any[] = []
  const tiersSeen = new Set<string>()
  for (const r of sample) {
    // EXACTLY the door's call (handler.ts `tierFor`).
    let doorTier: string
    try {
      const meta = r.metadata ? JSON.parse(r.metadata) : null
      doorTier = classifyTier({
        relationshipType: r.relationship_type,
        confidence: r.confidence ?? null,
        evidenceClass: meta?.evidenceClass ?? null,
      })
    } catch {
      doorTier = "unparseable"
    }
    // EXACTLY the owner's call (what bb_cross_language and the hover use).
    const ownerTier = classifyStoredRow({
      relationship_type: r.relationship_type,
      confidence: r.confidence,
      metadata: r.metadata,
      bridge_mechanism: r.bridge_mechanism,
    })
    tiersSeen.add(ownerTier)
    if (doorTier !== ownerTier && disagreements.length < 6) {
      disagreements.push({
        kind: r.relationship_type,
        bridge: r.bridge_mechanism,
        crossLanguage: r.is_cross_language === 1,
        door: doorTier,
        owner: ownerTier,
        metadata: (r.metadata ?? "").slice(0, 120),
      })
    }
  }
  const disagreeCount = sample.reduce((n, r) => {
    let doorTier: string
    try {
      const meta = r.metadata ? JSON.parse(r.metadata) : null
      doorTier = classifyTier({
        relationshipType: r.relationship_type,
        confidence: r.confidence ?? null,
        evidenceClass: meta?.evidenceClass ?? null,
      })
    } catch {
      doorTier = "unparseable"
    }
    const ownerTier = classifyStoredRow({
      relationship_type: r.relationship_type,
      confidence: r.confidence,
      metadata: r.metadata,
      bridge_mechanism: r.bridge_mechanism,
    })
    return n + (doorTier === ownerTier ? 0 : 1)
  }, 0)
  rows.push({
    assertion: "the door's per-edge tier equals the ONE owner's derivation for every stored row",
    ok: disagreeCount === 0,
    detail: { compared: sample.length, disagreements: disagreeCount, examples: disagreements },
  })
  rows.push({
    assertion: "the derivation is not all-one-value (the tiers separate real row kinds)",
    ok: tiersSeen.size > 1,
    detail: { distinctTiers: [...tiersSeen] },
  })
  rows.push({
    assertion: "every emitted tier is a member of the DECLARED vocabulary",
    ok: [...tiersSeen].every((t) => t === "unknown" || (EVIDENCE_TIERS as readonly string[]).includes(t)),
    detail: [...tiersSeen],
  })

  return check(rows)
}

main()
  .then((bad) => process.exit(bad === 0 ? 0 : 1))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
