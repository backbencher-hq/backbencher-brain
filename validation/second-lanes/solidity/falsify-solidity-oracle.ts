// FALSIFICATION for the solidity solc-free oracle (criterion 4, the PLAN's three-arm standard).
//
// LEDGER D12 rules that the registry's falsification triad — not the oracle's printed measurement strata
// — is what criterion 4's arm clause requires. A per-row checker must be shown to be able to say
// something other than OK before its number is recorded. This does that in BOTH directions:
//
//   PLANT-TARGET  take rows the oracle called OK and repoint them at a declaration with a DIFFERENT name
//                 that does not occur on the row's source line. Every one must become WRONG or UNVERIFIABLE;
//                 a row that still reads OK is a FALSE PASS.
//
//   PLANT-TEXT    take rows the oracle called OK and blank the source line the verdict reads. Every one
//                 must stop reading OK; a row that still reads OK is a FALSE PASS.
//
//   CONTROL-OPEN  an unplanted re-read must reproduce the baseline verdicts exactly.
//
// The oracle is NOT reimplemented here: each arm re-runs `oracle-solidity.ts` via `--verdicts` on a
// COPY of the store and a COPY of the corpus. The originals are opened read-only and never written.
// The three printed strata (ARM 1 plant-target / ARM 2 plant-plant / ARM 3 control-open) are measurement
// strata, not this triad; the oracle now also verifies the bound symbol's identity and the row's cited
// source line, so both plants are observable (baseline aggregates unchanged: 1419 / 0 / 0.000%).
//
// A plant that lands on UNVERIFIABLE is a REFUSAL, not a catch, and is counted separately.
//
// exit 0 = all three arms pass · exit 1 = an arm failed
// usage: npx tsx validation/second-lanes/solidity/falsify-solidity-oracle.ts [brain.db] [corpus root]
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, "../../..")
const ORACLE = path.join(HERE, "oracle-solidity.ts")
const TSX_CLI = path.join(ROOT, "node_modules/tsx/dist/cli.mjs")
const OUT = path.join(HERE, "FALSIFICATION.json")

const dbPath =
  process.argv[2] ??
  "<corpus-root>/mcp/backbencher-brain/.tmp-un3/solidity/projects/8d682457c6181d7a915b3163a63e534b41844114/brain.db"
const corpusSrc = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/solidity"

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

function parseAggregates(stdout: string): { decided: number; wrong: number; arm1: number; arm2: number; arm3: number } {
  const m = /DECIDED (\d+) · WRONG (\d+) · wrong-rate ([0-9.]+)%/.exec(stdout)
  const a1 = /ARM 1 plant-target : (\d+) decided/.exec(stdout)
  const a2 = /ARM 2 plant-plant  : (\d+) decided/.exec(stdout)
  const a3 = /ARM 3 control-open : (\d+) decided/.exec(stdout)
  if (!m || !a1 || !a2 || !a3) throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  return {
    decided: Number(m[1]),
    wrong: Number(m[2]),
    arm1: Number(a1[1]),
    arm2: Number(a2[1]),
    arm3: Number(a3[1]),
  }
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
  new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`).test(line)

type RowInfo = {
  id: string
  t: string
  tsid: string | null
  ln: number | null
  srcfile: string | null
  tgtfile: string | null
  tgtname: string | null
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

const dbHashBefore = sha256File(dbPath)
const corpusHashBefore = hashTree(corpusSrc)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sol-falsify-"))
console.log(`solidity oracle falsification`)
console.log(`  store : ${dbPath}`)
console.log(`  corpus: ${corpusSrc}`)
console.log(`  temp  : ${tmp}`)

try {
  // ── 0. BASELINE — the oracle as recorded in DONE-AUDIT / docs ───────────────────────────────────
  const base = runOracle(dbPath, corpusSrc, path.join(tmp, "verdicts-baseline.json"))
  console.log(`\nBASELINE — oracle output on the original store/corpus:`)
  console.log(
    base.stdout
      .trimEnd()
      .split("\n")
      .map((l) => `  ${l}`)
      .join("\n"),
  )
  const bl = parseAggregates(base.stdout)
  const baseVerdicts = base.verdicts
  const baseKeys = Object.keys(baseVerdicts)
  const baseOk = baseKeys.filter((k) => baseVerdicts[k] === "ok")
  console.log(
    `  baseline: ${bl.wrong} WRONG of ${bl.decided} decided (ARM 1 ${bl.arm1} · ARM 2 ${bl.arm2} · ARM 3 ${bl.arm3}), ${baseKeys.length} verdicts emitted`,
  )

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
      `SELECT r.id, r.relationship_type t, r.target_symbol_id tsid,
              r.line_number ln, f.relative_path srcfile, tf.relative_path tgtfile, ts.name tgtname
         FROM brain_relationship r
         LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
         LEFT JOIN brain_file f ON f.id = s.file_id
         LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         LEFT JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.relationship_type IN ('imports','extends')
          AND JSON_VALID(r.metadata)
        ORDER BY r.id`,
    )
    .all() as RowInfo[]
  const rowById = new Map(rows.map((r) => [r.id, r]))
  const okRows = baseOk.map((id) => rowById.get(id)).filter((r): r is RowInfo => !!r)
  console.log(`  baseline OK rows: ${baseOk.length} (${okRows.length} resolved in the store)`)

  // Arm attribution of an OK row: with 0 wrong, a bound import is ARM 1 (in-corpus import that binds),
  // a bound inheritance edge is ARM 2, and an unbound row is ARM 3 (control-open). Cross-checked below.
  const armOf = (r: RowInfo): "arm1" | "arm2" | "arm3" => {
    if (!(typeof r.tsid === "string" && r.tsid.length > 0)) return "arm3"
    return r.t === "imports" ? "arm1" : "arm2"
  }
  const okBound = okRows.filter((r) => typeof r.tsid === "string" && r.tsid.length > 0)
  const okUnbound = okRows.filter((r) => !(typeof r.tsid === "string" && r.tsid.length > 0))
  const armCounts = { arm1: 0, arm2: 0, arm3: 0 }
  for (const r of okRows) armCounts[armOf(r)]++
  console.log(
    `  OK rows by stratum: arm1=${armCounts.arm1} arm2=${armCounts.arm2} arm3=${armCounts.arm3} · bound=${okBound.length} · unbound (ARM 3 control rows, not repointable)=${okUnbound.length}`,
  )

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
  const textPairs: Array<{ rid: string; rel: string; ln: number; arm: string }> = []
  const textSkipped: string[] = []
  for (const r of okRows) {
    const rel = r.srcfile || ""
    if (!rel || !r.ln) {
      textSkipped.push(r.id)
      continue
    }
    if (sourceLine(corpusSrc, rel, r.ln) === null) {
      textSkipped.push(r.id)
      continue
    }
    textPairs.push({ rid: r.id, rel, ln: r.ln, arm: armOf(r) })
  }
  const editsByFile = new Map<string, Set<number>>()
  for (const p of textPairs) {
    const s = editsByFile.get(p.rel) ?? new Set<number>()
    s.add(p.ln)
    editsByFile.set(p.rel, s)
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
  const textWrong = { wrong: 0, unverifiable: 0, missing: 0 }
  for (const p of textPairs) {
    const v = text.verdicts[p.rid]
    if (v === undefined) {
      textMissing++
      textWrong.missing++
      stopped++
    } else if (v === "ok") textFalse++
    else {
      stopped++
      if (v === "wrong") textWrong.wrong++
      if (v === "unverifiable") textWrong.unverifiable++
    }
  }
  const tl = parseAggregates(text.stdout)
  const textOk = textPairs.length > 0 && stopped > 0 && textFalse === 0
  console.log(`\nPLANT-TEXT — ${textPairs.length} OK rows whose cited source line was blanked in a corpus copy`)
  console.log(`  stopped reading OK : ${stopped}/${textPairs.length} (${textWrong.wrong} wrong, ${textWrong.unverifiable} unverifiable, ${textWrong.missing} no longer decided)`)
  console.log(`  STILL-OK           : ${textFalse}  <- false passes`)
  if (textSkipped.length > 0) console.log(`  skipped (no cited line): ${textSkipped.length}`)
  console.log(`  planted oracle     : DECIDED ${tl.decided} · WRONG ${tl.wrong} (ARM 1 ${tl.arm1} · ARM 2 ${tl.arm2} · ARM 3 ${tl.arm3})`)
  console.log(`  result             : ${textOk ? "PASS" : "FAIL"}`)

  // ── 4. PLANT-TARGET — repoint OK bound rows at a differently-named declaration (store copy) ────
  const pool = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT s.id, s.name FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.language = 'solidity' AND s.symbol_type IN ('class','module','interface','enum','struct','function')
        ORDER BY s.id`,
    )
    .all() as Array<{ id: string; name: string }>
  const poolName = new Map(pool.map((p) => [p.id, p.name]))

  const targetPairs: Array<{ rid: string; newId: string; newName: string; origName: string; arm: string }> = []
  const targetSkipped: string[] = []
  let pi = 0
  for (const r of okBound) {
    const rel = r.srcfile || ""
    const line = sourceLine(corpusSrc, rel, r.ln)
    if (!rel || line === null) {
      targetSkipped.push(r.id)
      continue
    }
    const origName = r.tgtname ?? poolName.get(r.tsid!) ?? ""
    const specLeaf = String(r.tgtname ?? "").split(".").pop() ?? ""
    let chosen: { id: string; name: string } | null = null
    for (let tries = 0; tries < pool.length; tries++) {
      const cand = pool[pi % pool.length]!
      pi++
      if (cand.id === r.tsid) continue
      if (!cand.name || cand.name === origName) continue
      if (cand.name === specLeaf) continue
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cand.name)) continue
      if (wordOccurs(line, cand.name)) continue // a name the line already contains is not a clean plant
      chosen = cand
      break
    }
    if (!chosen) {
      targetSkipped.push(r.id)
      continue
    }
    targetPairs.push({ rid: r.id, newId: chosen.id, newName: chosen.name, origName, arm: armOf(r) })
  }

  let changed = 0
  {
    const w = new Database(dbCopy)
    const upd = w.prepare(`UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?`)
    const tx = w.transaction((items: typeof targetPairs) => {
      let n = 0
      for (const it of items) n += upd.run(it.newId, it.rid).changes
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
  const targetByArm: Record<string, { n: number; caught: number; refused: number; falsePass: number; missing: number }> = {}
  for (const p of targetPairs) {
    const v = target.verdicts[p.rid]
    const b = (targetByArm[p.arm] ??= { n: 0, caught: 0, refused: 0, falsePass: 0, missing: 0 })
    b.n++
    if (v === "wrong") {
      caught++
      b.caught++
    } else if (v === "unverifiable") {
      refused++
      b.refused++
    } else if (v === "ok") {
      targetFalse++
      b.falsePass++
    } else {
      targetMissing++
      b.missing++
    }
  }
  const tgl = parseAggregates(target.stdout)
  const targetOk =
    targetPairs.length > 0 && caught > 0 && targetFalse === 0 && caught + refused + targetMissing === targetPairs.length
  console.log(`\nPLANT-TARGET — ${targetPairs.length} OK bound rows repointed at a DIFFERENT-NAMED declaration in a store copy`)
  console.log(`  rows updated       : ${changed}`)
  console.log(`  caught-as-WRONG    : ${caught}/${targetPairs.length}`)
  console.log(`  refused-as-UNVERIFIABLE: ${refused}  (a refusal to vouch — neither catch nor pass)`)
  console.log(`  STILL-OK           : ${targetFalse}  <- false passes`)
  if (targetMissing > 0) console.log(`  no-verdict         : ${targetMissing}`)
  if (targetSkipped.length > 0) console.log(`  skipped (no candidate/line): ${targetSkipped.length}`)
  console.log(
    `  by arm             : ${Object.entries(targetByArm)
      .map(([a, x]) => `${a} n=${x.n} caught=${x.caught} refused=${x.refused} falsePass=${x.falsePass}`)
      .join(" · ")}`,
  )
  console.log(`  unbound OK rows not repointable (ARM 3 control rows): ${okUnbound.length}`)
  console.log(`  planted oracle     : DECIDED ${tgl.decided} · WRONG ${tgl.wrong} (ARM 1 ${tgl.arm1} · ARM 2 ${tgl.arm2} · ARM 3 ${tgl.arm3})`)
  console.log(`  result             : ${targetOk ? "PASS" : "FAIL"}`)

  // ── 5. originals untouched ────────────────────────────────────────────────────────────────────
  const dbHashAfter = sha256File(dbPath)
  const corpusHashAfter = hashTree(corpusSrc)
  const originalsUnchanged = dbHashAfter === dbHashBefore && corpusHashAfter === corpusHashBefore
  console.log(`\nORIGINALS — store and corpus sha256 unchanged after all runs`)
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
    oracle: path.relative(ROOT, ORACLE),
    store: dbPath,
    corpus: corpusSrc,
    storeSha256: { before: dbHashBefore, after: dbHashAfter, unchanged: dbHashBefore === dbHashAfter },
    corpusSha256: { before: corpusHashBefore, after: corpusHashAfter, unchanged: corpusHashBefore === corpusHashAfter },
    baseline: {
      decided: bl.decided,
      wrong: bl.wrong,
      rate: bl.decided === 0 ? 0 : bl.wrong / bl.decided,
      arms: { arm1: bl.arm1, arm2: bl.arm2, arm3: bl.arm3 },
      verdictsEmitted: baseKeys.length,
      ok: baseOk.length,
      okByStratum: armCounts,
    },
    plantTarget: {
      n: targetPairs.length,
      caught,
      refused,
      falsePasses: targetFalse,
      noVerdict: targetMissing,
      skipped: targetSkipped.length,
      byArm: targetByArm,
      unboundOkRowsNotRepointable: okUnbound.length,
      pass: targetOk,
    },
    plantText: {
      n: textPairs.length,
      stopped,
      wrong: textWrong.wrong,
      unverifiable: textWrong.unverifiable,
      noLongerDecided: textWrong.missing,
      falsePasses: textFalse,
      skipped: textSkipped.length,
      pass: textOk,
    },
    controlOpen: { matched: same, of: baseKeys.length, extra: extraKeys, pass: ctrlOk },
    originalsUnchanged,
    pass: passedAll,
  }
  fs.writeFileSync(OUT, JSON.stringify(artifact, null, 1), "utf8")
  console.log(`artifact -> ${OUT}`)
  process.exitCode = passedAll ? 0 : 1
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log(`temp dir removed: ${tmp}`)
}
