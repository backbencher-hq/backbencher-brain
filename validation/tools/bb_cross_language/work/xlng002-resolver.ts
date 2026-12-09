// validation/tools/bb_cross_language/work/xlng002-resolver.ts
//
// XLNG-002 red-first proof. The defect: `bb_cross_language` resolved the asked
// name with its OWN exact-only query, while the engine already owned a ladder
// (`resolveCrossLanguageName`: exact → case-folded → qualified → member-of-owned
// → containment). The handler never called it, so `Class.method`, `PAYMENT`,
// and a containment spelling were byte-identical to `zzzNoSuchSymbolXyz`.
//
// READ-ONLY against the reference store. Run:
//   BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng002-resolver.ts

import Database from "better-sqlite3"

const DB_PATH = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"

let checks = 0
let passed = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = "") => {
  checks++
  if (ok) passed++
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

process.env.BB_NO_AUTO_REFRESH = "1"
const { createToolHandlers } = await import("../../../../src/mcp/tool-handlers.ts")
const h: any = createToolHandlers()
const ask = async (symbol: string) => {
  const r = await h.bb_cross_language({ symbol }, { projectId: PID, projectPath: "/x" })
  const text = r?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* a refusal is text */ }
  return { text, parsed }
}

const db = new Database(DB_PATH, { readonly: true, fileMustExist: true })
const symbolExists = (name: string) =>
  Number((db.prepare("SELECT COUNT(*) AS n FROM brain_symbol WHERE project_id = ? AND name = ?").get(PID, name) as any)?.n ?? 0) > 0
const symbolExistsNoCase = (name: string) =>
  Number((db.prepare("SELECT COUNT(*) AS n FROM brain_symbol WHERE project_id = ? AND name = ? COLLATE NOCASE").get(PID, name) as any)?.n ?? 0) > 0

// ── pick probe symbols FROM the store, so the gate cannot rot ───────────────
const probe = db.prepare(
  `SELECT name FROM brain_symbol WHERE project_id = ? AND length(name) > 4 AND name GLOB '[A-Za-z]*'
    ORDER BY gravity_score DESC, id ASC LIMIT 1`,
).get(PID) as any
const REAL = String(probe?.name ?? "")
check("S1: the store yielded a real symbol to mix-case", REAL.length > 0, `real='${REAL}'`)

// ── 1 · exact still works (no regression) ─────────────────────────────────
const exact = await ask(REAL)
check("R1: an exact name still answers (not a refusal)", exact.parsed !== null, `text=${exact.text.slice(0, 80)}`)

// ── 2 · case folding ──────────────────────────────────────────────────────
const MIX = REAL === REAL.toUpperCase() ? REAL.toLowerCase() : REAL.toUpperCase()
check("S2: the mixed-case probe differs from the stored spelling", MIX !== REAL, `mix='${MIX}'`)
check("S3: and the store really holds the mixed spelling only by case", symbolExistsNoCase(MIX) && !symbolExists(MIX), `mix='${MIX}'`)
const mixed = await ask(MIX)
check(
  "R2: a case-only miss RESOLVES instead of answering 'not found'",
  mixed.parsed !== null,
  `text=${mixed.text.slice(0, 100)}`,
)
check(
  "R3: and the answer NAMES the spelling it actually resolved",
  mixed.parsed !== null && String(mixed.parsed.resolvedName ?? "") === REAL,
  `resolvedName=${mixed.parsed?.resolvedName}`,
)
check(
  "R4: and declares the match as approximate rather than exact",
  mixed.parsed?.resolution?.match === "case-folded" && mixed.parsed?.resolution?.approximate === true,
  `resolution=${JSON.stringify(mixed.parsed?.resolution)}`,
)

// ── 3 · qualified name ───────────────────────────────────────────────────
// Find a store row that HAS an owner, i.e. `Owner.member` is a real spelling.
const owned = db.prepare(
  `SELECT m.name AS m, o.name AS o FROM brain_symbol m JOIN brain_symbol o ON o.id = m.owner_symbol_id
    WHERE m.project_id = ? AND o.project_id = ? LIMIT 1`,
).get(PID, PID) as any
if (owned?.o && owned?.m) {
  const QUAL = `${owned.o}.${owned.m}`
  check("S4: the chosen qualified spelling is NOT itself a stored bare name", !symbolExists(QUAL), `qual='${QUAL}'`)
  const qualified = await ask(QUAL)
  check(
    `R5: 'Owner.member' (${QUAL}) resolves instead of answering 'not found'`,
    qualified.parsed !== null,
    `text=${qualified.text.slice(0, 100)}`,
  )
  check(
    "R6: and it reports WHICH ladder step fired",
    qualified.parsed?.resolution?.match !== undefined && qualified.parsed?.resolution?.match !== "exact",
    `match=${qualified.parsed?.resolution?.match}`,
  )
} else {
  check("S4: the store holds an ownership row to build a qualified probe", false, "no owner_symbol_id rows found")
}

// ── 4 · a genuinely absent name is STILL a refusal ────────────────────────
// The ladder must widen what resolves, never what a message calls absent.
const bogus = await ask("zzzNoSuchSymbolXyzQqq99")
check("R7: a genuinely absent name is still a refusal", bogus.parsed === null, `text=${bogus.text.slice(0, 80)}`)

// ── 5 · an exact match must win over a near-miss of the same letter ───────
// `match: "exact"` on the exact spelling, so a widened resolver cannot
// silently redirect an exact hit.
check("R8: an exact hit reports match 'exact', not a ladder step", exact.parsed?.resolution?.match === "exact", `match=${exact.parsed?.resolution?.match}`)

db.close()
console.log(`\nXLNG-002 resolver: ${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log(`XLNG-002: RED — ${failures.length} failing check(s)`)
  process.exit(1)
}
console.log("XLNG-002: GREEN")
