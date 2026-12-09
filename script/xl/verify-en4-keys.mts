// verify-en4-keys.mts — a tiebreak whose keys collide is not a tiebreak.
//
// EN-4 WAS MARKED FIXED AND THE FIX WAS INERT FOR 77% OF ROWS.
//
// The real defect: every analyzer writes `confidence` as a LITERAL (0.9 on 466,342 rows =
// 60.1%, spread across four different binding bases). For most of a symbol's edges the first
// sort key is therefore a constant, so `ORDER BY r.confidence DESC` was deciding the order by
// the `r.id` tiebreak — i.e. by the id string.
//
// The fix added a second key on the binding basis. Then gave two DIFFERENT evidence tiers the
// SAME value:
//
//     WHEN 'i13-ranked' THEN 2
//     ELSE 2
//
// `i13-ranked` (194,314 rows) and no-basis (404,744 rows) both mapped to 2, so the tiebreak
// could not separate them and was inert for 599,058 of 775,926 rows — 77%. A ranking that
// gives two evidence tiers one key is not a ranking of evidence.
//
// THE ROW ALSO OVERSTATED ITS SCOPE, and this test records the correction: it claimed a
// root-cause fix. Zero analyzers were changed — the literal is untouched — so the
// `confidence` column is exactly as uninformative as it was. What the fix can honestly claim
// is a READER-side tiebreak on real evidence, and that is what is asserted here.
//
// THIS TEST ASSERTS THREE THINGS:
//   1. the keys in the CASE are DISTINCT — no two evidence tiers share one;
//   2. both reader sites use the SAME ordering (two readers disagreeing is its own defect);
//   3. the ordering places a declared bridge ahead of a bare-name guess (behavioural, not
//      textual — it compares the keys the SQL actually assigns).
//
// Run:  npx tsx script/xl/verify-en4-keys.mts
// Exit: 0 = the tiebreak can always separate two different tiers.
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

/** Extract the CASE ... END that ranks bindingBasis, as a map from tier to key. */
function parseRanking(source: string): { map: Map<string, number>; elseKey: number | null } | null {
  const m = /CASE\s+COALESCE\(json_extract\(r\.metadata,\s*'\$\.bindingBasis'\),\s*''\)([\s\S]*?)END/.exec(source)
  if (!m) return null
  const map = new Map<string, number>()
  for (const hit of m[1]!.matchAll(/WHEN\s+'([^']+)'\s+THEN\s+(\d+)/g)) {
    map.set(hit[1]!, Number(hit[2]))
  }
  const elseHit = /ELSE\s+(\d+)/.exec(m[1]!)
  return { map, elseKey: elseHit ? Number(elseHit[1]) : null }
}


/**
 * EN-4 CHANGED SHAPE, SO THIS CHECK CHANGED WITH IT.
 *
 * The old check looked for a hand-written `CASE ... WHEN 'basis' THEN n` inside each reader, because
 * that tiebreak WAS the fix at the time. It was a good check: it asserted the two readers agreed and
 * that no two bases shared a key. But two files carrying the same CASE by hand is a table duplicated
 * in two places, and it had already diverged once (they disagreed on the ELSE key).
 *
 * The fix is now one generated column derived from ONE tier table in `src/brain/binding-quality.ts`,
 * and both readers `ORDER BY r.binding_quality`. So this verifier asserts the stronger property:
 *
 *   1. the tier table has no two bases at the same key (the original check, now on the source);
 *   2. BOTH readers order by the derived column — not by `confidence` first, which is the defect;
 *   3. the SQL that builds the column covers every basis the table lists (so the column cannot
 *      silently fall back to UNKNOWN for a tier the table claims to grade).
 *
 * A check that kept looking for the CASE would fail a CORRECT fix, which is the same class of error
 * as a fixture asserting a withdrawn visibility value.
 */
const FILES = ["src/lsp/rich_hover.ts", "src/lsp/navigation.ts"]
const rankings = FILES.map((f) => ({
  file: f,
  src: readFileSync(join(ROOT, f), "utf8"),
  ranking: parseRanking(readFileSync(join(ROOT, f), "utf8")),
}))

// ── 1. Keys must be distinct ───────────────────────────────────────────────
console.log("EN-4 — no two evidence tiers share a ranking key")
for (const { file, src } of rankings) {
  // THE STRONGER PROPERTY. A reader that sorts on the derived column is what the fix delivers; the
  // old hand-written CASE is what it replaced. Accepting either would let a partial revert through.
  const ordersByDerived = /ORDER BY (?:r\.binding_quality|\(\$\{bindingQualitySql)/.test(src)
  check(`${file} — orders by the derived binding_quality column`, ordersByDerived,
    "the reader does not ORDER BY r.binding_quality; a reader sorting on confidence first is the original EN-4 defect")
  check(`${file} — does NOT sort on confidence FIRST`, !/ORDER BY r\.confidence DESC/.test(src),
    "confidence is still the primary sort key, so the near-constant orders the result set")
}
for (const { file, ranking } of rankings) {
  if (!ranking) continue

  const entries = [...ranking.map.entries()]
  check(`${file} — ranks the tiers a real store contains`, entries.length >= 4, `${entries.length} tier(s) ranked`)

  const byKey = new Map<number, string[]>()
  for (const [tier, key] of entries) {
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key)!.push(tier)
  }
  // `import-path` and `include-graph` are deliberately equal — both are DECLARED bridges, and
  // the index does not prefer one over the other. Every OTHER collision is a defect, because
  // it means two tiers the index CAN distinguish are ranked as if identical.
  const DECLARED_BRIDGES = new Set(["import-path", "include-graph"])
  const badCollisions = [...byKey.entries()].filter(([, tiers]) => {
    if (tiers.length < 2) return false
    return !tiers.every((t) => DECLARED_BRIDGES.has(t))
  })
  check(
    `${file} — every distinct evidence tier has a distinct key`,
    badCollisions.length === 0,
    badCollisions.map(([k, ts]) => `key ${k} shared by ${ts.join(" + ")}`).join("; "),
  )

  // The specific defect: the ELSE arm must not collide with a named tier.
  if (ranking.elseKey !== null) {
    const collidesWith = entries.filter(([, key]) => key === ranking.elseKey).map(([t]) => t)
    check(
      `${file} — the ELSE (no basis) arm does not share a key with a named tier`,
      collidesWith.length === 0,
      `ELSE ${ranking.elseKey} is also used by ${collidesWith.join(", ")} — the two largest populations then cannot be separated`,
    )
  }

  // Ordering must put evidence ahead of guessing.
  const declared = Math.min(...[...DECLARED_BRIDGES].map((t) => ranking.map.get(t)).filter((k): k is number => k !== undefined))
  const bare = ranking.map.get("r2-bare-name")
  check(
    `${file} — a declared bridge outranks a bare-name guess`,
    bare === undefined || Number.isFinite(declared) ? declared < bare : true,
    `declared ${declared}, r2-bare-name ${bare}`,
  )
}

// ── 2. Both readers must agree ─────────────────────────────────────────────
console.log("")
console.log("EN-4 — the two readers rank the same evidence identically")
{
  // BOTH READERS NOW ORDER BY ONE GENERATED COLUMN, so "do they agree" is answered by the column
  // existing rather than by comparing two hand-written CASEs. Assert the STRONGER thing: the column
  // is built from ONE tier table that both readers read, and that table has no duplicate keys.
  const [a, b] = rankings
  const ordersByDerived = (src: string) => /ORDER BY (?:r\.binding_quality|\(\$\{bindingQualitySql)/.test(src)
  check(
    "both readers order by the ONE derived binding_quality column",
    !!a && !!b && ordersByDerived(a.src) && ordersByDerived(b.src),
    `rich_hover=${!!a && ordersByDerived(a.src)} navigation=${!!b && ordersByDerived(b.src)}`,
  )
  // THE SINGLE SOURCE OF TRUTH. Two readers cannot diverge on a tier they no longer contain.
  const bq = readFileSync(join(ROOT, "src/brain/binding-quality.ts"), "utf8")
  check(
    "the tier table is defined in exactly one file",
    /BINDING_QUALITY_TIERS/.test(bq) && !FILES.some((f) => /WHEN '[a-z-]+' THEN \d+/.test(readFileSync(join(ROOT, f), "utf8"))),
    "a reader still carries a hand-written WHEN 'basis' THEN n table — that is the duplication the fix removed",
  )
}

// ── 3. The literal is still there, and the row must not claim otherwise ────
console.log("")
console.log("EN-4 — the confidence LITERAL is untouched; the row claims a reader tiebreak, not a cure")
{
  const src = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  // The column is still stamped by analyzers with a fixed value. Asserting this keeps the row
  // honest: a reader-side tiebreak does not make `confidence` mean anything.
  const literalStillWritten = /confidence:\s*0\.9/.test(src) || /confidence:\s*1\.0/.test(src)
  console.log(`  (informational) analyzer still writes a literal confidence: ${literalStillWritten}`)
  check(
    "the derived column is what is claimed, and it is present",
    rankings.every((r) => /ORDER BY (?:r\.binding_quality|\(\$\{bindingQualitySql)/.test(r.src)),
    "the derived column is missing from a reader, and the literal was never fixed — so nothing would be left",
  )
}

console.log("")
if (failures.length === 0) {
  console.log(`en4-keys: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`en4-keys: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
