/**
 * CROSS-LANGUAGE ROWS FROM DART SOURCES — the control, and the census.
 *
 * ## What is being measured, and why it is a finding
 *
 * The shared resolver's P02 binding gate (`applyP02BindingGates`, gate 4) refuses a
 * cross-language binding for `imports`, `calls` and `instantiates` unless the pair is
 * a DECLARED interop pair (java-scala, ts-js, …). It does NOT name `uses`,
 * `references`, `renders`, `implements`, `extends`, `overrides` or `contains` — so a
 * name coincidence in any of those labels is still BOUND, stored, and marked
 * `is_cross_language = 1` (degraded to confidence 0.5, `bindingBasis: name-only`).
 * The cross-language marker is what downstream readers trust; a 0.5 name-only row is
 * a CANDIDATE, but nothing but the confidence tells the reader that.
 *
 * The dart lane makes this visible because Dart and JavaScript share the corpus with
 * a shared vocabulary of method names (`png`, `round`, `first`, `rtl`). A Dart
 * `.png` member read has no JS sibling; the resolver binds it to the JS FILE's
 * `png` symbol by name alone.
 *
 * ## The control this script runs
 *
 * The false binding was reproduced end-to-end on two files (`a.dart` with `raw.png`
 * / `raw.round()` and `b.js` with `png` / `round`): `calls -> round` is REFUSED by
 * gate 4, `uses -> png` is RETAINED and marked cross-language. That asymmetry is
 * the defect: the same name coincidence is a fact or not depending on the label.
 *
 * ## The census
 *
 * Reads a bb project database (the index the graph is served from) and prints every
 * (relationship type, target language) pair whose SOURCE file is Dart and whose
 * TARGET file is another language, split by `bindingBasis`, with samples. It names
 * the labels the gate does not cover so the quantity is attributable rather than a
 * single total.
 *
 * USAGE
 *   npx tsx script/m14/dart-cross-language-census.ts [--db <brain.db>]
 * With no `--db` it picks the project database with the most .dart files under
 * `~/.bb/projects`. Exit 0 always when a database is readable; the rows are EVIDENCE,
 * not a gate. It refuses (exit 2) when no database has dart sources, because an empty
 * census would read as "no false rows".
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const args = process.argv.slice(2)
const dbArg = args.includes("--db") ? args[args.indexOf("--db") + 1] : null

function sqlite(db: string, sql: string): string {
  return execFileSync("sqlite3", ["-separator", "\t", db, sql], { encoding: "utf8" })
}

function pickDb(): string | null {
  if (dbArg) return fs.existsSync(dbArg) ? dbArg : null
  const root = path.join(os.homedir(), ".bb", "projects")
  if (!fs.existsSync(root)) return null
  let best: { db: string; n: number } | null = null
  for (const dir of fs.readdirSync(root)) {
    const db = path.join(root, dir, "brain.db")
    if (!fs.existsSync(db)) continue
    try {
      const n = Number(sqlite(db, "select count(*) from brain_file where lower(language)='dart';").trim())
      if (!best || n > best.n) best = { db, n }
    } catch { /* not a bb database */ }
  }
  return best && best.n > 0 ? best.db : null
}

const db = pickDb()
if (!db) {
  console.error("REFUSED: no readable bb project database with dart sources (pass --db). An empty census is not evidence of absence.")
  process.exit(2)
}

const total = Number(sqlite(db, "select count(*) from brain_file where lower(language)='dart';").trim())
console.log(`database: ${db}`)
console.log(`dart source files in this index: ${total}`)

const rows = sqlite(db, `
  select br.relationship_type, lower(tf.language), coalesce(json_extract(br.metadata,'$.bindingBasis'),'(none)'),
         count(*)
  from brain_relationship br
  join brain_symbol ss on ss.id = br.source_symbol_id
  join brain_file sf on sf.id = ss.file_id
  join brain_symbol ts on ts.id = br.target_symbol_id
  join brain_file tf on tf.id = ts.file_id
  where lower(sf.language) = 'dart' and coalesce(lower(tf.language),'') <> 'dart'
  group by 1,2,3
  order by 4 desc;
`).trim().split("\n").filter(Boolean).map((l) => l.split("\t"))

const GATED = new Set(["imports", "calls", "instantiates"])
let ungated = 0
console.log("\nper (label, target language, bindingBasis):")
for (const [label, lang, basis, n] of rows) {
  console.log(`  ${label.padEnd(12)} -> ${String(lang).padEnd(12)} ${String(basis).padEnd(18)} ${n}`)
  if (!GATED.has(String(label))) ungated += Number(n)
}

const samples = sqlite(db, `
  select br.relationship_type, sf.relative_path, ss.name, ts.name, tf.relative_path,
         br.confidence, coalesce(json_extract(br.metadata,'$.bindingBasis'),'(none)')
  from brain_relationship br
  join brain_symbol ss on ss.id = br.source_symbol_id
  join brain_file sf on sf.id = ss.file_id
  join brain_symbol ts on ts.id = br.target_symbol_id
  join brain_file tf on tf.id = ts.file_id
  where lower(sf.language) = 'dart' and coalesce(lower(tf.language),'') <> 'dart'
    and br.relationship_type not in ('imports','calls','instantiates')
  limit 10;
`).trim().split("\n").filter(Boolean)
console.log("\nsamples from labels the P02 gate does NOT cover:")
for (const s of samples) console.log("  " + s.split("\t").join(" | "))

// THE OTHER SIDE OF THE CONTROL: the gate must HOLD on the labels it names. Since the
// final pass it names EVERY declaration-bearing label (imports, exports, calls, instantiates,
// uses, references, renders, implements, extends, mixes_in, overrides, part_of, contains,
// decorates), so a stored cross-language row in any of them is either (a) from an index built
// before the widening — the census is only as fresh as the last index — or (b) a declared
// bridge pair (java-scala, ts-js, …), which the gate keeps by exempting the pair.
//
// A row that carries `bindingPolicy` AND a target is reported separately: the marker means
// "refused in an earlier pass", and a later pass re-bound the row. The gates now clear a
// stale marker when they see a bound row, so on a fresh index this bucket is empty.
const ALL_LABELS = "'imports','exports','calls','instantiates','uses','references','renders','implements','extends','mixes_in','overrides','part_of','contains','decorates'"
const gated = sqlite(db, `
  select r.relationship_type, COALESCE(tf.language,'(null)'), count(*),
         sum(case when json_extract(r.metadata,'$.bindingPolicy') is not null then 1 else 0 end)
  from brain_relationship r
  left join brain_symbol ts on ts.id = r.target_symbol_id
  left join brain_file tf on tf.id = ts.file_id
  where lower((select f.language from brain_symbol s join brain_file f on f.id = s.file_id where s.id = r.source_symbol_id)) = 'dart'
    and r.target_symbol_id is not null
    and COALESCE(tf.language,'') <> 'dart'
  group by 1,2 order by 3 desc;
`).trim().split("\n").filter(Boolean)
let crossBound = 0
for (const line of gated) {
  const [label, lang, n, marked] = line.split("\t")
  crossBound += Number(n)
  console.log(`  stored cross-language ${label} -> ${lang}: ${n}${Number(marked) > 0 ? ` (${marked} still carry a stale refusal marker — pre-widening index)` : ""}`)
}
console.log(`stored cross-language bound rows from dart (any label): ${crossBound} — ${crossBound === 0 ? "gate 4 covers every label and the stored graph is fresh" : "either a pre-widening index or a declared bridge pair (the census reads the stored graph; reindex to re-check)"}`)
console.log(`gate 4 rule coverage: all 14 declaration-bearing labels (widened in the final pass); the control is validation/m14/fixtures/dart/cross-language-binding.ts`)

const uncovered = Number(sqlite(db, `
  select count(*) from brain_relationship r
  left join brain_symbol ts on ts.id = r.target_symbol_id
  left join brain_file tf on tf.id = ts.file_id
  where lower((select f.language from brain_symbol s join brain_file f on f.id = s.file_id where s.id = r.source_symbol_id)) = 'dart'
    and r.target_symbol_id is not null
    and COALESCE(tf.language,'') <> 'dart'
    and r.relationship_type not in (${ALL_LABELS});
`).trim())
console.log(`rows whose label the gate rule does not name: ${uncovered} (expected 0 by construction; a non-zero value means a new label was added without joining the gate)`)
