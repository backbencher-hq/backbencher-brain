// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — one-shot ledger writer for pass 2: it APPENDS the measured
// mechanism to GRPH-013's existing Open cell and files IMP-021. It touches only
// the cells it names, and the canonical parser validates the result.
// WHY IT IS SHAPED THIS WAY — GRPH-013 was filed by the Lead from a correct
// observation with the wrong cause (fan-out budget). Rewriting another author's
// Issue cell would erase what was observed; the correction belongs in Fixed with
// the measurement that overturns it, which is how §0.8b is applied.
import { readFileSync, writeFileSync } from "node:fs"

const LEDGER = "docs/TOOLS-LEDGER.md"
const lines = readFileSync(LEDGER, "utf8").split("\n")
const find = (id: string) => {
  const i = lines.findIndex((l) => l.startsWith(`| ${id} `))
  if (i === -1) throw new Error(`${id} not found`)
  return i
}
const cells = (line: string) => line.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim())

// ── GRPH-013: replace the Open cell with the measured mechanism + option (c) ──
{
  const i = find("GRPH-013")
  const c = cells(lines[i])
  if (c.length !== 6) throw new Error(`GRPH-013 has ${c.length} cells`)
  c[4] = "**FIXED AS A DECLARATION (option c) — the cause is the BYTE FITTER, not the fan-out budget, and that correction is mine.** The original framing blamed `DEFAULT_BUDGET = 50` interacting inversely with the site cap. Measured isolation shows otherwise: with the payload ceiling raised (`BB_PAYLOAD_BUDGET_BYTES=8388608`) the same probe becomes STRICTLY MONOTONIC on bettercap (`Run` `totalCallers` 263 → 325 → 425 → 554 at `edgeLimit` 50/100/200/500), so the engine is monotonic and only the transport cut inverts it. With the default budget a larger site allowance produces MORE edges, the fitter has more to drop, and because it keeps a SLICE of each array the delivered page shrinks: `Run` returned rows 161 → 118 → 111 while its engine total rose 387 → 800 → 961, and `Session` 177 → 125 → 122 against a total of 240 → 736 → 898. **Why not (a) or (b):** both raise the fan-out budget, and holding `edgeLimit` fixed while raising ONLY the budget multiplies engine edges (`Run`: 800 → 2203 at 200, 961 → 4296 at 500), so the fitter drops proportionally more and the page shrinks further — (b) would make the symptom worse by construction. Option (c) is the truth: the inversion is not a defect once declared, because the engine genuinely did produce more edges and the answer must not pretend otherwise. Descriptor and `docs/BB_GRAPH.md` now state that raising `edgeLimit` can reduce the delivered page and that `truncationReasons` carrying `payload-byte-budget-exhausted` names the bound that actually bound."
  c[5] = "**VERIFIED 2026-12-13** on the real corpus (bettercap, DIST verified FRESH via `verify-dist-freshness.ts` before measuring; `npx tsup` run first). Both-corpus numbers recorded in the Fixed cell; monotonic control re-measured live (`Run` 263/325/425/554 with an 8 MB ceiling). Doc table re-verified field-by-field against the live tool. Gate `validation/tools/bb_graph/verify-count-arithmetic.ts` proves the arithmetic still holds while the page moves inversely — VERIFIED"
  lines[i] = `| ${c.join(" | ")} |`
}

// ── IMP-021: bb_impact declares a truncated count as exact ────────────────────
{
  const i = find("IMP-020")
  const row = [
    "IMP-021",
    "**high (declared-bounds defect, filed by grph-lead)**",
    '**`bb_impact` reports a TRUNCATED count as EXACT.** Its summary carries `truncated: true` with a truncation reason, and beside it `totalsAreLowerBounds: false` — the flag whose whole job is to say the counts are floors. Measured through the PUBLIC tool door on bettercap (1,981 files · 55,829 symbols · 112,221 relationships): `bb_impact {"symbol":"Exec"}` → `engineTruncated: true`, reason `caller-budget-exhausted`, `totalsAreLowerBounds: **false**`, `totalCountIfKnown: 93`; same shape on `Session` (`lower: false`, reason `caller-budget-exhausted`). The count is provably a floor: the same walk with the fan-out budget raised lifts the engine total from **138 to 850** (`Exec`) and **340 to 1000** (`Session`), so 93 was never a total. `bb_graph` had this same class as GRPH-009 (clock) and GRPH-012 (fan-out budget + whole-answer cap) and is fixed at the handler; `bb_impact` cannot inherit that fix because `src/lsp/impact.ts:1741` reads `summary?.totalsAreLowerBounds === true` STRAIGHT FROM THE ENGINE and never passes through `src/mcp/tools/bb_graph/handler.ts`. `src/lsp/impact.ts:1063` sets `timeBudgetMs: IMPACT_WALK_TIME_CEILING_MS` (1500), so the clock is a live bound on this path too',
    "`validation/tools/bb_graph/sweep/pass2-engine-patch-evidence.log` (public-door rows, the floor proof, and the exact reader line); probes `pass2-impact-door.ts`, `pass2-impact-floor2.ts`; reader `src/lsp/impact.ts:1741`; clock `src/lsp/impact.ts:1063`; engine flags set at `graph-engine.ts:1365`/`:1640`/`:1176` only",
    "**FILED, NOT FIXED — routed to `imp-lead` (§0.6).** Not this lane's scope: the fix is either a handler/listener change in `src/lsp/impact.ts` or the shared-engine patch that GRPH-009's owner saved unapplied at `validation/tools/bb_graph/audit/GRPH-009-engine-patch.diff`. Because a shared-engine change makes `bb_impact` revise its own counts, the decision and the measurement belong to `imp-lead`, not here. Recommended start: read the saved patch, derive the flag from the reasons the answer already publishes (`truncationReasons`), and prove the same floor property on `Exec`/`Session` before and after",
    "OPEN (imp-lead)",
  ]
  lines.splice(i + 1, 0, `| ${row.join(" | ")} |`)
}

writeFileSync(LEDGER, lines.join("\n"))
console.log("GRPH-013 updated; IMP-021 filed")
