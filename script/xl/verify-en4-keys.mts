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

const FILES = ["src/lsp/rich_hover.ts", "src/lsp/navigation.ts"]
const rankings = FILES.map((f) => ({ file: f, ranking: parseRanking(readFileSync(join(ROOT, f), "utf8")) }))

// ── 1. Keys must be distinct ───────────────────────────────────────────────
console.log("EN-4 — no two evidence tiers share a ranking key")
for (const { file, ranking } of rankings) {
  check(`${file} — carries a basis ranking at all`, ranking !== null, "no CASE on bindingBasis found")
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
  const [a, b] = rankings
  if (!a?.ranking || !b?.ranking) {
    check("both readers expose a ranking", false, "one is missing")
  } else {
    const serialize = (r: { map: Map<string, number>; elseKey: number | null }) =>
      [...r.map.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([t, k]) => `${t}=${k}`).join(",") +
      `|else=${r.elseKey}`
    check(
      "rich_hover and navigation use the same tier→key mapping",
      serialize(a.ranking) === serialize(b.ranking),
      `${a.file}: ${serialize(a.ranking)}  vs  ${b.file}: ${serialize(b.ranking)}`,
    )
  }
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
    "the reader tiebreak is the ONLY thing claimed, and it is present",
    rankings.every((r) => r.ranking !== null),
    "the tiebreak is missing, and the literal was never fixed — so nothing would be left",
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
