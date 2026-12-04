#!/usr/bin/env node
/**
 * FLEET-WIDE 14-KIND AUDIT — the sixth BOOM condition, read across ALL 50 languages at once.
 *
 * WHY THIS EXISTS. Clause 6 is a PER-LANE check: the gate refuses a lane that stays silent about a
 * relationship kind. But no lane can see the fleet, so "which languages actually answer all 14?" had
 * no instrument until now — every answer was a lane's own summary, and a summary is not a census.
 *
 * WHAT IT READS. Each lane's OWN committed `validation/m14/instruments/<lang>/incoming-declaration.json`,
 * nothing else. No runs, no network, no state: the same files produce the same table on any machine.
 *
 * THE THREE STATES, and only the middle one is a defect (mirrors clause 6 exactly):
 *   PRODUCED          the kind carries a `count` or `edges` (0 is a MEASUREMENT, absent is not)
 *   NOT EXPRESSIBLE   `expressibility.verdict === "notExpressible"` AND a reason AND a run falsifier
 *   SILENT            neither — the defect. There is deliberately no field to declare this state.
 *
 * READS ALL FOUR KEY SPELLINGS the fleet actually wrote, measured, not assumed:
 *   bare `extends` · `extends_…` · `extends·…` (U+00B7, go) · `extends:…` (groovy) — see gate R107.
 *
 * ⚠ THE FLOOR. This audits DECLARATIONS, not truth. A `notExpressible` ruling is a CLAIM; the gate's
 * grammar refuter is what tests it (gate R109), and that refuter can REFUTE a claim but never prove
 * one — a node list is evidence of presence, never of absence. So this table says what each lane
 * CLAIMS, and "ANSWERED" means "answered for", never "answered correctly".
 *
 * Usage: node script/m14/kind-audit.mjs [--json] [instrumentDir]
 */
import { readFileSync, existsSync, readdirSync } from "node:fs"

const KINDS = [
  "calls", "imports", "extends", "implements", "uses", "references", "contains",
  "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of",
]
const SEPARATORS = ["_", "\u00b7", ":"]
const JSON_MODE = process.argv.includes("--json")
const argDir = process.argv.slice(2).find((a) => !a.startsWith("--"))
const DIR = argDir ?? "validation/m14/instruments"

const langs = readdirSync(DIR)
  .filter((d) => existsSync(`${DIR}/${d}/incoming-declaration.json`))
  .sort()

const rows = []
for (const lang of langs) {
  let j
  try { j = JSON.parse(readFileSync(`${DIR}/${lang}/incoming-declaration.json`, "utf8")) }
  catch (e) { rows.push({ lang, error: String(e).slice(0, 60), produced: [], notExpr: [], silent: [...KINDS] }); continue }
  const cr = j.causeRulings ?? {}
  // R112: a kind stated under `__byKind` is AUTHORITATIVE — it is clause 6's own namespace, kept
  // apart from clause 3's cause rulings so a cause named `imports_targets_…` cannot be misread as a
  // rival count for the kind `imports`. Mirrors the gate exactly.
  const byKind = (cr.__byKind && typeof cr.__byKind === "object") ? cr.__byKind : undefined
  const objEntries = Object.entries(cr).filter(([k, v]) => k !== "__byKind" && v && typeof v === "object")
  const produced = [], notExpr = [], silent = []
  for (const kind of KINDS) {
    const bare = cr[kind]
    const pref = objEntries.filter(([key]) => SEPARATORS.some((s) => key.startsWith(kind + s)))
    // A BARE KEY WINS over a prefixed one — the gate resolves them the same way (:3631), so this
    // audit and the gate can never disagree about which ruling is the kind's.
    const prefer = byKind && typeof byKind[kind] === "object" ? byKind[kind] : null
    const ruling = prefer ?? ((bare && typeof bare === "object") ? bare : (pref.length ? pref[0][1] : null))
    if (!ruling) { silent.push(kind); continue }
    const ex = ruling.expressibility
    if (ex && ex.verdict === "notExpressible") {
      const hasReason = typeof ex.reason === "string" && ex.reason.trim() !== ""
      const f = ex.falsifier
      const hasFalsifier = f && typeof f.run === "string" && f.run.trim() !== "" &&
                           typeof f.wouldFail === "string" && f.wouldFail.trim() !== ""
      notExpr.push({ kind, complete: hasReason && hasFalsifier })
      continue
    }
    const n = ruling.count !== undefined ? ruling.count : ruling.edges
    if (n === undefined || n === null) { silent.push(kind + " (NO COUNT)"); continue }
    produced.push({ kind, n })
  }
  rows.push({ lang, produced, notExpr, silent })
}

if (JSON_MODE) {
  console.log(JSON.stringify({
    instrument: "script/m14/kind-audit.mjs",
    kinds: KINDS,
    langs: rows,
    answeredAll14: rows.filter((r) => r.silent.length === 0).map((r) => r.lang),
  }, null, 2))
  process.exit(0)
}

console.log("lang".padEnd(13) + "prod".padStart(5) + "notExp".padStart(8) + "silent".padStart(8) + "   silent / incomplete kinds")
for (const r of rows.sort((a, b) => a.silent.length - b.silent.length || a.lang.localeCompare(b.lang))) {
  const badNotExpr = r.notExpr.filter((n) => !n.complete).map((n) => n.kind + "!NOFALSIFIER")
  const tail = [...r.silent, ...badNotExpr]
  console.log(
    r.lang.padEnd(13) +
    String(r.produced.length).padStart(5) +
    String(r.notExpr.length).padStart(8) +
    String(tail.length).padStart(8) +
    "   " + tail.slice(0, 6).join(",") + (tail.length > 6 ? ` +${tail.length - 6}` : ""),
  )
}

const done = rows.filter((r) => r.silent.length === 0 && r.notExpr.every((n) => n.complete))
console.log(`\nANSWERED ALL 14 (silent about none): ${done.length} of ${rows.length}`)
console.log(`  -> ${done.map((r) => r.lang).join(", ") || "none"}`)
console.log(`LANES SILENT ABOUT ALL 14: ${rows.filter((r) => r.silent.length === KINDS.length).length} of ${rows.length}`)
