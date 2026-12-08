/**
 * RULE #1 — FALSIFY THE CHECKER BEFORE ANY TABLE.
 *
 * Arms that MUST go RED (WRONG), and arms that must NOT (false-positive controls). Arm A2 is the
 * decisive one: the target's name is literally on the source line, yet the file cannot reach that
 * declaration. A name-presence checker CANNOT fail A2 - which is why passing it proves this is not
 * that checker.
 */
import Database from "better-sqlite3"
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { makeCtx, verifyRow } from "./lib-verify-typescript.mts"

const SRC = process.argv[2]!
const dir = mkdtempSync(path.join(tmpdir(), "seed-"))
const COPY = path.join(dir, "brain.db")
copyFileSync(SRC, COPY)
const db = new Database(COPY)
const ctx = makeCtx(db, process.argv[3] ?? "")

// A cross-file pair whose source file LITERALLY writes the target's name.
const cands = db.prepare(`
  SELECT ss.file_id sfid, ts.file_id tfid, ts.name tname, ss.name sname,
         sf.relative_path srp, tf.relative_path trp, ts.symbol_type tkind
    FROM brain_symbol ss
    JOIN brain_file sf ON sf.id = ss.file_id AND sf.language IN ('typescript','tsx')
    JOIN brain_symbol ts ON ts.symbol_type='method' AND ts.name='add'
    JOIN brain_file tf ON tf.id = ts.file_id AND tf.language IN ('typescript','tsx')
   WHERE ss.file_id != ts.file_id
     AND ss.file_id NOT IN (SELECT file_id FROM brain_symbol WHERE name='add')
     AND ss.file_id NOT IN (SELECT file_id FROM brain_import WHERE imported_name='add' OR imported_as='add')
   GROUP BY ss.file_id LIMIT 20`).all() as any[]

let pair: any = null, seedLine = -1
for (const c of cands) {
  const fi = ctx.fileById.get(String(c.sfid))!
  const lines = readFileSync(fi.abs, "utf8").split("\n")
  // the name must appear as a MEMBER access (`.add(`), not as a declaration of it
  const idx = lines.findIndex((l) => /\.\s*add\s*\(/.test(l) && !/\b(function|const|let|var|class)\b\s+add\b/.test(l))
  if (idx >= 0) { pair = c; seedLine = idx + 1; break }
}
if (!pair) { console.error("no seed pair found"); process.exit(2) }
const srcLines = readFileSync(ctx.fileById.get(String(pair.sfid))!.abs, "utf8").split("\n")
console.log(`seed: source ${pair.srp}:${seedLine}  target ${pair.trp} (method ${pair.tname})`)
console.log(`seed line: ${srcLines[seedLine - 1]!.trim().slice(0, 76)}`)

const rowOf = (over: any) => ({
  id: "seeded", relType: "calls", line: seedLine,
  sfile: pair.sfid, srp: pair.srp, sp: "",
  tfile: pair.tfid, tname: pair.tname, oname: null, basis: "seeded",
  ...over,
})
const arms = [
  { name: "A1 wrong file, name absent from line", row: rowOf({ line: 1 }), expect: "WRONG" },
  { name: "A2 wrong file, name IS on the line", row: rowOf({}), expect: "WRONG" },
  { name: "A3 same-file binding (control)", row: rowOf({ tfile: pair.sfid }), expect: "UNVERIFIABLE" },
]
const g = [...ctx.globals][0]
if (g) arms.push({ name: `A4 registered global: ${g}`, row: rowOf({ tname: g }), expect: "OK" })

let pass = 0, fail = 0
for (const a of arms) {
  const { verdict, why } = verifyRow(ctx, a.row)
  const ok = verdict === a.expect
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${a.name.padEnd(36)} expect=${a.expect.padEnd(13)} got=${verdict.padEnd(13)} {${why}}`)
  ok ? pass++ : fail++
}
console.log(`\nfalsification: ${pass} pass, ${fail} fail`)
db.close()
process.exit(fail === 0 ? 0 : 1)
