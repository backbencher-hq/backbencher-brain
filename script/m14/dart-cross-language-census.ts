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

// THE OTHER SIDE OF THE CONTROL: gate 4 must HOLD on the labels it names. A bound
// calls/imports/instantiates row from dart to another language is a REGRESSION — and the
// marker tells us WHICH mechanism produced it, which matters:
//
//   * rows with NO `bindingPolicy` were never refused: the gate did not run on this index;
//   * rows WITH `bindingPolicy = refused-cross-language-leaf` were refused and are STILL
//     BOUND — the refusal is applied (target_symbol_id = NULL) and something later re-bound
//     the row by name while leaving the marker. That is a SHARED-RESOLVER ordering defect
//     (the analyzer cannot produce this: it publishes an unqualified Dart member read, and
//     binding it to a JavaScript symbol is the resolver's decision), and it is reported
//     separately so a machinery defect is never mis-filed as a dart regression.
const gated = sqlite(db, `
  select coalesce(json_extract(br.metadata,'$.bindingPolicy'),'(no marker)'), count(*)
  from brain_relationship br
  join brain_symbol ss on ss.id = br.source_symbol_id
  join brain_file sf on sf.id = ss.file_id
  join brain_symbol ts on ts.id = br.target_symbol_id
  join brain_file tf on tf.id = ts.file_id
  where lower(sf.language) = 'dart' and coalesce(lower(tf.language),'') <> 'dart'
    and br.relationship_type in ('imports','calls','instantiates')
  group by 1 order by 2 desc;
`).trim().split("\n").filter(Boolean)
let gatedRows = 0
for (const line of gated) {
  const [marker, n] = line.split("\t")
  const count = Number(n)
  gatedRows += count
  console.log(`gate 4 label cross-language rows (${marker}): ${count}${marker === "(no marker)" ? " — THE GATE DID NOT RUN ON THIS INDEX" : " — marked REFUSED but still bound (shared-resolver ordering defect, not a dart emission)"}`)
}
console.log(`gate 4 (imports/calls/instantiates) cross-language rows from dart: ${gatedRows} — ${gatedRows === 0 ? "holds" : "REGRESSED (see the marker split above)"}`)
console.log(`\nUNCOVERED cross-language rows (labels outside gate 4): ${ungated}`)
console.log("the gate covers imports/calls/instantiates only; every label here binds by name and is stored as a candidate")
console.log("shared-resolver item (not this lane's file): add uses/references/renders/implements/extends to gate 4, or require import-path/FFI evidence for any cross-language row")
