/**
 * FALSIFICATION of the C verifier — the check the lead required before any table is believed.
 *
 * The lead's own first version passed 28,317 of 28,317 and was worthless because it asked "is
 * the name on the line", which a wrong-file binding satisfies by definition. A verifier that
 * cannot fail is not evidence. So this seeds rows whose correctness is KNOWN BY CONSTRUCTION and
 * requires the verifier to produce exactly the expected verdict on each.
 *
 * THE SEEDS ARE BUILT IN A COPY OF THE STORE, never the real one: this script copies the db,
 * mutates the copy, runs the verifier's rules over the copy and the original, and reports where
 * they differ. If a seed does not move the verifier, the verifier is blind to that class.
 */
import Database from "better-sqlite3"
import { copyFileSync, mkdirSync, readFileSync } from "node:fs"
import * as path from "node:path"

const src = process.argv[2]
if (!src) { console.error("usage: falsify-c.mts <brain.db>"); process.exit(2) }
// THE COPY LIVES IN THE WORKSPACE: /tmp is wiped between tool calls here, so a copy written
// there can vanish mid-run and make a passing assertion meaningless.
const dir = path.join(process.cwd(), ".tmp-c-family", "falsify")
mkdirSync(dir, { recursive: true })
const copy = path.join(dir, "brain.db")
copyFileSync(src, copy)
console.log(`seeded store: ${copy}`)

const db = new Database(copy) // writable copy
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p

// ── pick stable seeds from the REAL store's shape ───────────────────────────────────────────
// SEED 1: a same-file `calls` row re-pointed at a `static` function in an unrelated .c file.
//         Provenance: this is EXACTLY the R1 class. Expected verdict WRONG.
const seed1 = db.prepare(`
  SELECT r.id id, sf.relative_path srp, r.line_number ln, ts.name tname, tf.relative_path trp
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id JOIN brain_file tf ON tf.id = ts.file_id
   WHERE r.project_id = ? AND r.relationship_type = 'calls' AND sf.id = tf.id
     AND ss.name <> ts.name AND sf.language = 'csharp' LIMIT 1`).get(projectId) as any
if (!seed1) { console.error("no seed1 candidate"); process.exit(1) }
const staticTarget = db.prepare(`
  SELECT ts.id id, ts.name n, tf.relative_path rp FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
   WHERE ts.visibility = 'private' AND tf.relative_path LIKE 'Src/%'
     AND NOT EXISTS (SELECT 1 FROM brain_symbol o JOIN brain_file of2 ON of2.id = o.file_id
        WHERE o.id = ts.owner_symbol_id AND of2.relative_path LIKE ? )
   LIMIT 1`).get(seed1.srp.replace(/[^/]*$/, '%')) as any
if (!staticTarget) { console.error("no static target available"); process.exit(1) }
db.prepare("UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?").run(staticTarget.id, seed1.id)
console.log(`SEED 1 (R1 class: private outside owner): ${seed1.srp}:${seed1.ln} re-pointed -> static ${staticTarget.n} in ${staticTarget.rp}`)
console.log(`        original target was ${seed1.tname} in ${seed1.trp}`)

// SEED 2: a row whose target name CANNOT be on the line — point a `calls` row at a symbol
//         whose name is absent from the source text. Expected verdict WRONG (R3).
const seed2 = db.prepare(`
  SELECT r.id id, sf.path sp, sf.relative_path srp, r.line_number ln
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
   WHERE r.project_id = ? AND r.relationship_type = 'calls' AND r.line_number IS NOT NULL
     AND sf.language = 'csharp' AND r.id <> ? LIMIT 1`).get(projectId, seed1.id) as any
const absurd = db.prepare(`
  SELECT ts.id id, ts.name n FROM brain_symbol ts
   WHERE ts.name = 'zzz_never_on_any_line_zzz' LIMIT 1`).get() as any
let absurdId = absurd?.id
if (!absurdId) {
  // no such symbol exists; create one in a scratch file so the seed is possible at all
  const anyFile = db.prepare("SELECT id FROM brain_file WHERE language='csharp' LIMIT 1").get() as any
  absurdId = `${projectId}:falsify:zzz_never_on_any_line_zzz:1`
  db.prepare(`INSERT INTO brain_symbol (id, project_id, file_id, name, qualified_name, symbol_type,
     line_start, line_end, byte_start, byte_end) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(absurdId, projectId, anyFile.id, "zzz_never_on_any_line_zzz", "zzz_never_on_any_line_zzz", "function", 1, 2, 0, 1)
}
db.prepare("UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?").run(absurdId, seed2.id)
console.log(`SEED 2 (R3 class): ${seed2.srp}:${seed2.ln} re-pointed -> absent name zzz_never_on_any_line_zzz`)
if (seed1.id === seed2.id) { console.error("FATAL: the two seeds target the SAME row, so one overwrites the other"); process.exit(1) }

// SEED 3: a CONTROL — a row that must stay OUT of WRONG. A cross-file call to an `extern`
//         function that the target file legitimately defines. If the verifier calls this WRONG
//         it has false positives. Expected verdict NOT wrong.
const seed3 = db.prepare(`
  SELECT r.id id, sf.relative_path srp, r.line_number ln, ts.name tname, tf.relative_path trp
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id JOIN brain_file tf ON tf.id = ts.file_id
   WHERE r.project_id = ? AND r.relationship_type = 'calls'
     AND sf.id <> tf.id AND ts.is_static = 0 AND ts.symbol_type = 'function'
     AND tf.relative_path LIKE '%.h' LIMIT 1`).get(projectId) as any
if (seed3) console.log(`SEED 3 (CONTROL, must stay non-WRONG): ${seed3.srp}:${seed3.ln} -> ${seed3.tname} in ${seed3.trp}`)

db.close()

// ── run the SAME verifier binary over both stores and diff ───────────────────────────────────
const { execSync } = await import("node:child_process")
const run = (p: string) => {
  const out = execSync(`npx tsx script/xl/verify/run-csharp.mts ${p} csharp`, { encoding: "utf8", cwd: process.cwd(), maxBuffer: 64 * 1024 * 1024 })
  // `WRONG population (first 20)` is a PAGE, not the set, so diffing it is dominated by
  // ordering churn. The rule-hit line is an exact census and is what the assertions read.
  const wrongLines = new Set(out.split("\n").filter((l) => l.includes("] ") && (l.includes("R1-") || l.includes("R2-") || l.includes("R3-"))).map((l) => l.trim()))
  const m = /WRONG = (\d+) of (\d+)/.exec(out)
  const rh = /R1\(private outside owner\)=(\d+)\s+R2\(internal cross-assembly\)=(\d+)\s+R3\(name absent\)=(\d+)/.exec(out)
  return { wrong: Number(m?.[1] ?? -1), total: Number(m?.[2] ?? -1),
           r1: Number(rh?.[1] ?? -1), r2: Number(rh?.[2] ?? -1), r3: Number(rh?.[3] ?? -1),
           lines: wrongLines, out }
}
const base = run(src)
console.log(`\nbaseline: WRONG=${base.wrong} of ${base.total}`)
const seeded = run(copy)
console.log(`seeded  : WRONG=${seeded.wrong} of ${seeded.total}`)

const added = [...seeded.lines].filter((l) => !base.lines.has(l))
const removed = [...base.lines].filter((l) => !seeded.lines.has(l))
console.log(`\nverdict deltas: +${added.length} new WRONG lines, -${removed.length} lost`)

// ── the three assertions ────────────────────────────────────────────────────────────────────
const say = (ok: boolean, msg: string) => console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}`)
say(seeded.wrong > base.wrong, `the checker GOES RED on seeded wrong rows (${base.wrong} -> ${seeded.wrong})`)
say(seeded.r1 > base.r1, `SEED 1 raised the R1 census (${base.r1} -> ${seeded.r1})`)
say(seeded.r3 > base.r3, `SEED 2 raised the R3 census (${base.r3} -> ${seeded.r3})`)
// SEED 3 control: it must NOT appear among the added WRONG lines
if (seed3) {
  const controlHit = added.some((l) => l.includes(`${seed3.srp}:${seed3.ln}`))
  say(!controlHit, `SEED 3 CONTROL is NOT called WRONG (${seed3.srp}:${seed3.ln})`)
}
console.log("\n--- new WRONG lines produced by the seeds ---")
for (const l of added.slice(0, 10)) console.log(`  ${l}`)
