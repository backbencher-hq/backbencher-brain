// FALSIFICATION for the php source oracle (criterion 4, the PLAN's three-arm standard).
//
// LEDGER D12 rules that the registry's falsification triad — not the oracle's printed measurement
// strata — is what criterion 4's arm clause requires. A per-row checker must be shown to be able to
// say something other than OK before its number is recorded. This does that in BOTH directions:
//
//   PLANT-TARGET  take rows the oracle called OK and bound to a symbol, and repoint them at a
//                 declaration with a DIFFERENT name that does not occur on the row's source line.
//                 Every one must become WRONG or UNVERIFIABLE; a row that still reads OK is a
//                 FALSE PASS.
//
//   PLANT-TEXT    take rows the oracle called OK and blank the source line the verdict reads. Every
//                 one must stop reading OK; a row that still reads OK is a FALSE PASS.
//
//   CONTROL-OPEN  an unplanted re-read must reproduce the baseline verdicts exactly.
//
// The oracle is NOT reimplemented here: each arm re-runs `oracle-php.ts` via `--verdicts` on a COPY
// of the store (better-sqlite3 `.backup`) and a COPY of the corpus. The originals are opened
// read-only and never written; their sha256 is recorded before and after and must be unchanged.
// The three printed strata (ARM 1 plant-target / ARM 2 plant-plant / ARM 3 control-open) are
// measurement strata, not this triad; the oracle verifies the bound symbol's identity and the row's
// cited source line in verdict mode, so both plants are observable. The baseline aggregates are
// unchanged: 9,204 decided / 7,089 wrong / 77.021% (ARM 1 7,078, ARM 2 603, ARM 3 1,523).
//
// NOTE ON THIS LANE'S OK POPULATION: 7,089 of the 9,204 wrong rows are r1-withdrawn refusals (they
// are NOT ok — a refusal is a refusal), so the OK population is 2,115 rows of which 592 are bound
// to a symbol. plant-target's denominator is the 592 bound OK rows, not 9,204; disclosed exactly.
//
// A plant that lands on UNVERIFIABLE is a REFUSAL, not a catch, and is counted separately.
//
// exit 0 = all three arms pass · exit 1 = an arm failed
// usage: npx tsx validation/second-lanes/php/falsify-php-oracle.ts [brain.db] [corpus root]
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, "../../..")
const ORACLE = path.join(HERE, "oracle-php.ts")
const TSX_CLI = path.join(ROOT, "node_modules/tsx/dist/cli.mjs")
const OUT = path.join(HERE, "FALSIFICATION.json")

const dbPath =
  process.argv[2] ??
  "<corpus-root>/mcp/backbencher-brain/.tmp-s2-php/projects/a25d2224b779d56e58218e780a937bdbb8373957/brain.db"
const corpusSrc = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/phpmyadmin"

type Verdict = "ok" | "wrong" | "unverifiable"

function runOracle(db: string, corpus: string, verdictOut: string): { stdout: string; verdicts: Record<string, Verdict> } {
  const stdout = execFileSync(
    process.execPath,
    [TSX_CLI, ORACLE, db, corpus, "--verdicts", verdictOut],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
  const verdicts = JSON.parse(fs.readFileSync(verdictOut, "utf8")) as Record<string, Verdict>
  return { stdout, verdicts }
}

function parseDecided(stdout: string): { decided: number; wrong: number; rate: number } {
  const m = /DECIDED (\d+) · WRONG (\d+) · wrong-rate ([0-9.]+)%/.exec(stdout)
  if (!m) throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  const decided = Number(m[1])
  const wrong = Number(m[2])
  return { decided, wrong, rate: decided === 0 ? 0 : wrong / decided }
}

function parseArms(stdout: string): { arm1: string; arm2: string; arm3: string } {
  const grab = (n: number): string => {
    const m = new RegExp(`ARM ${n} [^:]+: (\\d+) decided · (\\d+)`).exec(stdout)
    return m ? `${m[1]}/${m[2]}` : "unparsed"
  }
  return { arm1: grab(1), arm2: grab(2), arm3: grab(3) }
}

function sha256File(p: string): string {
  const h = crypto.createHash("sha256")
  h.update(fs.readFileSync(p))
  return h.digest("hex")
}

function hashTree(root: string): string {
  const h = crypto.createHash("sha256")
  const files: string[] = []
  ;(function walk(d: string) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) files.push(path.relative(root, p).split(path.sep).join("/"))
    }
  })(root)
  files.sort()
  for (const rel of files) {
    h.update(rel)
    h.update("\0")
    h.update(fs.readFileSync(path.join(root, rel)))
    h.update("\0")
  }
  return h.digest("hex")
}

const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const wordOccurs = (line: string, name: string): boolean =>
  name.length > 0 && new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`).test(line)

type RowInfo = {
  id: string
  t: string
  tsid: string | null
  ln: number | null
  srcfile: string | null
  se: string | null
}

const lineCacheByRoot = new Map<string, Map<string, string[] | null>>()
function sourceLine(root: string, rel: string, ln: number | null): string | null {
  if (!rel || !ln) return null
  let cache = lineCacheByRoot.get(root)
  if (!cache) {
    cache = new Map()
    lineCacheByRoot.set(root, cache)
  }
  if (!cache.has(rel)) {
    try {
      cache.set(rel, fs.readFileSync(path.join(root, rel), "utf8").split("\n"))
    } catch {
      cache.set(rel, null)
    }
  }
  const ls = cache.get(rel)
  if (!ls || ln < 1 || ln > ls.length) return null
  return ls[ln - 1]!
}

/** The row's cited (file, line), mirroring oracle-php.ts's rowLine: the source_external column for
 *  file-level import rows, the row-id `:rel:file:<path>:` path when present, else the source
 *  symbol's file (extends rows are symbol-level). */
function citedFileLine(key: string, rowsById: Map<string, RowInfo>): { file: string | null; ln: number | null } {
  const r = rowsById.get(key)
  if (!r) return { file: null, ln: null }
  let file: string | null = null
  if (typeof r.se === "string" && r.se.length > 0) file = r.se
  else {
    const m = /:rel:file:([^:]+):/.exec(key)
    if (m && typeof m[1] === "string" && m[1] !== "") file = m[1]
    else if (typeof r.srcfile === "string" && r.srcfile.length > 0) file = r.srcfile
  }
  return { file, ln: r.ln === null || r.ln === undefined ? null : Number(r.ln) }
}

const dbHashBefore = sha256File(dbPath)
const corpusHashBefore = hashTree(corpusSrc)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "php-falsify-"))
console.log(`php oracle falsification`)
console.log(`  store : ${dbPath}`)
console.log(`  corpus: ${corpusSrc}`)
console.log(`  temp  : ${tmp}`)

try {
  // ── 0. BASELINE — the oracle as recorded in oracle-php.out.txt ──────────────────────────────────
  const base = runOracle(dbPath, corpusSrc, path.join(tmp, "verdicts-baseline.json"))
  console.log(`\nBASELINE — oracle output on the original store/corpus:`)
  console.log(
    base.stdout
      .trimEnd()
      .split("\n")
      .slice(0, 8)
      .map((l) => `  ${l}`)
      .join("\n"),
  )
  const bl = parseDecided(base.stdout)
  const arms = parseArms(base.stdout)
  const baseVerdicts = base.verdicts
  const baseKeys = Object.keys(baseVerdicts)
  const baseOk = baseKeys.filter((k) => baseVerdicts[k] === "ok")
  console.log(
    `  baseline: ${bl.wrong} WRONG of ${bl.decided} decided (${(bl.rate * 100).toFixed(3)}%), ${baseKeys.length} verdicts emitted (${baseOk.length} ok, ${baseKeys.length - baseOk.length} wrong)`,
  )
  console.log(`  baseline arms: ARM1 ${arms.arm1} · ARM2 ${arms.arm2} · ARM3 ${arms.arm3}`)

  // ── 1. copies — a 1:1 store copy (SQLite backup) and two corpus copies ─────────────────────────
  const controlCorpus = path.join(tmp, "corpus-control")
  const plantedCorpus = path.join(tmp, "corpus-planted")
  fs.cpSync(corpusSrc, controlCorpus, { recursive: true })
  fs.cpSync(corpusSrc, plantedCorpus, { recursive: true })
  const dbCopy = path.join(tmp, "brain.db")
  {
    const src = new Database(dbPath, { readonly: true })
    await src.backup(dbCopy)
    src.close()
  }
  console.log(`\n  copies: db ${(fs.statSync(dbCopy).size / 1e6).toFixed(0)} MB, corpus x2`)

  // rows the plants may draw on, from the original store (read-only)
  const rows: RowInfo[] = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.line_number ln,
              r.source_external se,
              (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
                WHERE ss.id = r.source_symbol_id) AS srcfile
         FROM brain_relationship r
        WHERE r.relationship_type IN ('imports','extends','implements','instantiates','references','calls','uses')
        ORDER BY r.id`,
    )
    .all() as RowInfo[]
  const rowById = new Map(rows.map((r) => [r.id, r]))
  const okRows = baseOk.map((id) => rowById.get(id)).filter((r): r is RowInfo => !!r)
  const okBoundRows = okRows.filter((r) => typeof r.tsid === "string" && r.tsid.length > 0)
  console.log(`  baseline OK rows: ${baseOk.length} (${okRows.length} store rows; ${okBoundRows.length} bound to a symbol)`)

  // ── 2. CONTROL-OPEN — unplanted re-read must reproduce the baseline exactly ────────────────────
  const ctrl = runOracle(dbCopy, controlCorpus, path.join(tmp, "verdicts-control.json"))
  let same = 0
  for (const k of baseKeys) if (ctrl.verdicts[k] === baseVerdicts[k]) same++
  const ctrlKeys = Object.keys(ctrl.verdicts)
  const extraKeys = ctrlKeys.filter((k) => !(k in baseVerdicts)).length
  const ctrlOk = same === baseKeys.length && baseKeys.length > 0 && extraKeys === 0
  console.log(`\nCONTROL-OPEN — unplanted re-read on the copies`)
  console.log(`  matched : ${same}/${baseKeys.length} verdicts reproduce exactly`)
  console.log(`  extra   : ${extraKeys} verdicts not present in the baseline`)
  console.log(`  result  : ${ctrlOk ? "PASS" : "FAIL"}`)

  // ── 3. PLANT-TEXT — blank the source line each OK verdict reads (corpus copy only) ─────────────
  const textPairs: Array<{ key: string; file: string; ln: number }> = []
  const textSkipped: string[] = []
  for (const k of baseOk) {
    const { file, ln } = citedFileLine(k, rowById)
    if (!file || !ln) {
      textSkipped.push(k)
      continue
    }
    if (sourceLine(corpusSrc, file, ln) === null) {
      textSkipped.push(k)
      continue
    }
    textPairs.push({ key: k, file, ln })
  }
  const editsByFile = new Map<string, Set<number>>()
  for (const p of textPairs) {
    const s = editsByFile.get(p.file) ?? new Set<number>()
    s.add(p.ln)
    editsByFile.set(p.file, s)
  }
  for (const [rel, lns] of editsByFile) {
    const abs = path.join(plantedCorpus, rel)
    const ls = fs.readFileSync(abs, "utf8").split("\n")
    for (const ln of lns) if (ln >= 1 && ln <= ls.length) ls[ln - 1] = ""
    fs.writeFileSync(abs, ls.join("\n"), "utf8")
  }
  const text = runOracle(dbCopy, plantedCorpus, path.join(tmp, "verdicts-planttext.json"))
  let stopped = 0
  let textFalse = 0
  let textMissing = 0
  let textUnverifiable = 0
  let textWrong = 0
  for (const p of textPairs) {
    const v = text.verdicts[p.key]
    if (v === undefined) {
      textMissing++
      stopped++
    } else if (v === "ok") textFalse++
    else {
      stopped++
      if (v === "unverifiable") textUnverifiable++
      else if (v === "wrong") textWrong++
    }
  }
  const tl = parseDecided(text.stdout)
  const textOk = textPairs.length > 0 && stopped > 0 && textFalse === 0
  console.log(`\nPLANT-TEXT — ${textPairs.length} OK rows whose cited source line was blanked in a corpus copy`)
  console.log(`  stopped reading OK : ${stopped}/${textPairs.length}`)
  console.log(`    (unverifiable=${textUnverifiable} · wrong=${textWrong} · no-longer-decided=${textMissing})`)
  console.log(`  STILL-OK           : ${textFalse}  <- false passes`)
  if (textSkipped.length > 0) console.log(`  skipped (no cited line): ${textSkipped.length}`)
  console.log(`  planted oracle     : DECIDED ${tl.decided} · WRONG ${tl.wrong}`)
  console.log(`  result             : ${textOk ? "PASS" : "FAIL"}`)

  // ── 4. PLANT-TARGET — repoint OK bound rows at a differently-named declaration (store copy) ────
  const pool = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT s.id, s.name FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.language = 'php' ORDER BY s.id`,
    )
    .all() as Array<{ id: string; name: string }>
  const poolName = new Map(pool.map((p) => [p.id, p.name]))

  const targetPairs: Array<{ key: string; newId: string; newName: string; origName: string }> = []
  const targetSkipped: string[] = []
  let pi = 0
  for (const r of okBoundRows) {
    const { file, ln } = citedFileLine(r.id, rowById)
    const line = file && ln ? sourceLine(corpusSrc, file, ln) : null
    if (!file || line === null || r.tsid === null) {
      targetSkipped.push(r.id)
      continue
    }
    const origName = poolName.get(r.tsid) ?? ""
    let chosen: { id: string; name: string } | null = null
    for (let tries = 0; tries < pool.length; tries++) {
      const cand = pool[pi % pool.length]!
      pi++
      if (cand.id === r.tsid) continue
      if (!cand.name || cand.name === origName) continue
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cand.name)) continue
      if (wordOccurs(line, cand.name)) continue // a name the line already contains is not a clean plant
      chosen = cand
      break
    }
    if (!chosen) {
      targetSkipped.push(r.id)
      continue
    }
    targetPairs.push({ key: r.id, newId: chosen.id, newName: chosen.name, origName })
  }

  let changed = 0
  {
    const w = new Database(dbCopy)
    const upd = w.prepare(`UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?`)
    const tx = w.transaction((items: typeof targetPairs) => {
      let n = 0
      for (const it of items) n += upd.run(it.newId, it.key).changes
      return n
    })
    changed = tx(targetPairs)
    w.close()
  }
  const target = runOracle(dbCopy, controlCorpus, path.join(tmp, "verdicts-planttarget.json"))
  let caught = 0
  let refused = 0
  let targetFalse = 0
  let targetMissing = 0
  for (const p of targetPairs) {
    const v = target.verdicts[p.key]
    if (v === "wrong") caught++
    else if (v === "unverifiable") refused++
    else if (v === "ok") targetFalse++
    else targetMissing++
  }
  const tgl = parseDecided(target.stdout)
  const targetOk =
    targetPairs.length > 0 && caught > 0 && targetFalse === 0 && caught + refused + targetMissing === targetPairs.length
  console.log(`\nPLANT-TARGET — ${targetPairs.length} OK bound rows repointed at a DIFFERENT-NAMED declaration in a store copy`)
  console.log(`  rows updated       : ${changed}`)
  console.log(`  caught-as-WRONG    : ${caught}/${targetPairs.length}`)
  console.log(`  refused-as-UNVERIFIABLE: ${refused}  (a refusal to vouch — neither catch nor pass)`)
  console.log(`  STILL-OK           : ${targetFalse}  <- false passes`)
  if (targetMissing > 0) console.log(`  no-verdict         : ${targetMissing}`)
  if (targetSkipped.length > 0) console.log(`  skipped (no candidate/line): ${targetSkipped.length}`)
  console.log(`  planted oracle     : DECIDED ${tgl.decided} · WRONG ${tgl.wrong}`)
  console.log(`  result             : ${targetOk ? "PASS" : "FAIL"}`)

  // ── 5. originals untouched ────────────────────────────────────────────────────────────────────
  const dbHashAfter = sha256File(dbPath)
  const corpusHashAfter = hashTree(corpusSrc)
  const originalsUnchanged = dbHashAfter === dbHashBefore && corpusHashAfter === corpusHashBefore
  console.log(`\nORIGINALS — store and corpus sha256 unchanged after all runs`)
  console.log(`  store  before ${dbHashBefore}`)
  console.log(`  store  after  ${dbHashAfter}`)
  console.log(`  corpus before ${corpusHashBefore}`)
  console.log(`  corpus after  ${corpusHashAfter}`)
  console.log(`  result  : ${originalsUnchanged ? "PASS" : "FAIL"}`)

  const armsFired = [
    targetPairs.length > 0 ? `plant-target (n=${targetPairs.length}, caught=${caught}, refused=${refused})` : "plant-target (NOT FIRED)",
    textPairs.length > 0 ? `plant-text (n=${textPairs.length}, stopped=${stopped})` : "plant-text (NOT FIRED)",
    ctrlOk ? `control-open (matched=${same}/${baseKeys.length})` : "control-open (FAILED)",
  ]
  console.log(`\nARMS FIRED: ${armsFired.join(" · ")}`)

  const passedAll = targetOk && textOk && ctrlOk && originalsUnchanged
  console.log("=".repeat(78))
  console.log(
    `FALSIFICATION: ${passedAll ? "PASS" : "FAIL"}  (target=${targetOk ? "PASS" : "FAIL"}, text=${textOk ? "PASS" : "FAIL"}, control=${ctrlOk ? "PASS" : "FAIL"})`,
  )
  console.log("=".repeat(78))

  const artifact = {
    baseline: {
      wrong: bl.wrong,
      decided: bl.decided,
      rate: bl.rate,
      arms,
      verdicts: { ok: baseOk.length, wrong: baseKeys.length - baseOk.length },
    },
    plantTarget: {
      n: targetPairs.length,
      caught,
      refused,
      falsePasses: targetFalse,
      skipped: targetSkipped.length,
      note: "OK bound rows only: 7,089 of 9,204 decided rows are r1-withdrawn refusals (not ok), so the OK population is 2,115 of which 592 are bound",
    },
    plantText: {
      n: textPairs.length,
      stopped,
      stoppedBreakdown: { unverifiable: textUnverifiable, wrong: textWrong, noLongerDecided: textMissing },
      falsePasses: textFalse,
      skipped: textSkipped.length,
    },
    controlOpen: { matched: same, of: baseKeys.length },
    originalsUnchanged,
    armsFired,
    pass: passedAll,
  }
  fs.writeFileSync(OUT, JSON.stringify(artifact, null, 1), "utf8")
  console.log(`artifact -> ${OUT}`)
  process.exitCode = passedAll ? 0 : 1
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log(`temp dir removed: ${tmp}`)
}
