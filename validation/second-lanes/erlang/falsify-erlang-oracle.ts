// FALSIFICATION for the erlang STORE-BINDING oracle (criterion 4, the PLAN's three-arm standard).
//
// LEDGER D12 rules that the registry's falsification triad — not the oracle's printed measurement
// strata — is what criterion 4's arm clause requires. A per-row checker must be shown to be able to
// say something other than OK before its number is recorded. This does that in BOTH directions:
//
//   PLANT-TARGET  take rows the oracle called OK and bound to a symbol, and repoint them at a
//                 declaration with a DIFFERENT name that does not occur on the row's cited source
//                 line. Every one must become WRONG or UNVERIFIABLE; a row that still reads OK is a
//                 FALSE PASS. Rows the verdict cannot repoint (OK rows with no bound target — this
//                 lane's ARM 3 control-open rows) are skipped and disclosed, not counted as caught or
//                 false pass.
//
//   PLANT-TEXT    take rows the oracle called OK and blank the source line the verdict reads in a
//                 COPY of the corpus. Every one must stop reading OK; a row that still reads OK is a
//                 FALSE PASS.
//
//   CONTROL-OPEN  an unplanted re-read must reproduce the baseline verdicts exactly.
//
// The oracle is NOT reimplemented here: each arm re-runs `oracle-erlang-store.ts` via `--verdicts` on a
// COPY of the store (better-sqlite3 `.backup`) and a COPY of the corpus. The originals are opened
// read-only and never written; their sha256 is recorded before and after and must be unchanged. The
// oracle's verdict mode verifies the bound symbol's identity (its name is the call's function leaf and,
// for a remote call, its file is the module's declaring file) and the row's cited source line (non-blank
// and naming the leaf), so both plants are observable. The scoring counters are not touched by verdict
// mode: the baseline is DECIDED 8,716 · WRONG 73 · 0.838% (ARM 1 0 ABSENT, ARM 2 1,132, ARM 3 7,584,
// ARM 4 1; WITHDRAWN 5,456 excluded).
//
// A plant that lands on UNVERIFIABLE is a REFUSAL, not a catch, and is counted separately.
//
// NOTE ON THIS LANE'S OK POPULATION: the oracle's baseline OK rows include 7,530 unbound ARM 3
// control rows (external calls that correctly bind nothing). A plant-target cannot repoint an unbound
// row, so plant-target's denominator is the OK rows bound to a symbol (ARM 2 = 1,055); the unbound OK
// rows are plant-text-only and disclosed exactly. ARM 1 is ABSENT in this store (no .hrl carries a
// file-identity symbol to bind to), so there are no ARM 1 rows in any population.
//
// exit 0 = all three arms pass · exit 1 = an arm failed
// usage: npx tsx validation/second-lanes/erlang/falsify-erlang-oracle.ts [brain.db] [corpus root]
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, "../../..")
const ORACLE = path.join(HERE, "oracle-erlang-store.ts")
const TSX_CLI = path.join(ROOT, "node_modules/tsx/dist/cli.mjs")
const OUT = path.join(HERE, "FALSIFICATION.json")

const dbPath =
  process.argv[2] ??
  path.join(ROOT, ".tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db")
const corpusSrc = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/rebar3"

// The recorded store-of-record baseline (oracle-erlang-store.out.txt, DONE-AUDIT / docs/analyzers/erlang.md).
const RECORDED = { decided: 8716, wrong: 73, arm1: 0, arm2: 1132, arm3: 7584, arm4: 1, withdrawn: 5456 }

type Verdict = "ok" | "wrong" | "unverifiable"

// ── character-scan helpers (no regex literals, lane rule) ──────────────────────────────────────────
function readDigits(s: string, from: number): { value: number; end: number } | null {
  let i = from
  while (i < s.length && s[i] === " ") i++
  let v = 0
  let n = 0
  let dot = false
  let frac = 0
  let fracN = 0
  for (; i < s.length; i++) {
    const c = s[i]!
    if (c >= "0" && c <= "9") {
      if (dot) {
        frac = frac * 10 + (c.charCodeAt(0) - 48)
        fracN++
      } else v = v * 10 + (c.charCodeAt(0) - 48)
      n++
    } else if (c === "." && !dot) {
      dot = true
    } else break
  }
  if (n === 0) return null
  let pow = 1
  for (let k = 0; k < fracN; k++) pow *= 10
  return { value: dot ? v + frac / pow : v, end: i }
}
function intAfter(line: string, marker: string): number | null {
  const at = line.indexOf(marker)
  if (at < 0) return null
  const r = readDigits(line, at + marker.length)
  return r ? r.value : null
}
function floatAfter(line: string, marker: string): number | null {
  const at = line.indexOf(marker)
  if (at < 0) return null
  const r = readDigits(line, at + marker.length)
  return r ? r.value : null
}
function lineWith(text: string, marker: string): string | null {
  for (const l of text.split("\n")) if (l.indexOf(marker) >= 0) return l
  return null
}

function parseAggregates(stdout: string): {
  decided: number
  wrong: number
  rate: number
  withdrawn: number
  arm1: number
  arm2: number
  arm3: number
  arm4: number
} {
  const decLine = lineWith(stdout, "DECIDED ")
  const a1Line = lineWith(stdout, "ARM 1 plant-target :")
  const a2Line = lineWith(stdout, "ARM 2 plant-plant  :")
  const a3Line = lineWith(stdout, "ARM 3 control-open :")
  const a4Line = lineWith(stdout, "ARM 4 self-contradiction")
  if (!decLine || !a1Line || !a2Line || !a3Line || !a4Line) {
    throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  }
  const decided = intAfter(decLine, "DECIDED ")
  const wrong = intAfter(decLine, " WRONG ")
  const rate = floatAfter(decLine, "wrong-rate ")
  const withdrawn = intAfter(decLine, " WITHDRAWN ")
  const arm1 = intAfter(a1Line, "ARM 1 plant-target :")
  const arm2 = intAfter(a2Line, "ARM 2 plant-plant  :")
  const arm3 = intAfter(a3Line, "ARM 3 control-open :")
  const arm4 = intAfter(a4Line, "):")
  if (
    decided === null || wrong === null || rate === null || withdrawn === null ||
    arm1 === null || arm2 === null || arm3 === null || arm4 === null
  ) {
    throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  }
  return { decided, wrong, rate, withdrawn, arm1, arm2, arm3, arm4 }
}

function runOracle(db: string, corpus: string, verdictOut: string): { stdout: string; verdicts: Record<string, Verdict> } {
  const stdout = execFileSync(
    process.execPath,
    [TSX_CLI, ORACLE, db, corpus, "--verdicts", verdictOut],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
  const verdicts = JSON.parse(fs.readFileSync(verdictOut, "utf8")) as Record<string, Verdict>
  return { stdout, verdicts }
}

/** Streaming sha256 (chunked readSync): robust for the store of record and any copy. */
function sha256File(p: string): string {
  const h = crypto.createHash("sha256")
  const fd = fs.openSync(p, "r")
  const buf = Buffer.allocUnsafe(8 * 1024 * 1024)
  try {
    let pos = 0
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos)
      if (n <= 0) break
      h.update(buf.subarray(0, n))
      pos += n
    }
  } finally {
    fs.closeSync(fd)
  }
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

const isIdentChar = (c: string | undefined): boolean =>
  c !== undefined &&
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "@")

/** `name` occurs in `line` bounded by non-identifier characters (a clean plant: the repointed name
 *  must NOT already appear on the line; and the verdict's word match is the same scan). */
function wordOccurs(line: string, name: string): boolean {
  if (name.length === 0 || line.length < name.length) return false
  let from = 0
  for (;;) {
    const at = line.indexOf(name, from)
    if (at < 0) return false
    const before = at > 0 ? line[at - 1] : undefined
    const after = at + name.length < line.length ? line[at + name.length] : undefined
    if (!isIdentChar(before) && !isIdentChar(after)) return true
    from = at + 1
  }
}
function isIdent(name: string): boolean {
  if (name.length === 0 || !isIdentChar(name[0])) return false
  for (let i = 1; i < name.length; i++) if (!isIdentChar(name[i])) return false
  return true
}

/** The function leaf of a call row's `target_external`: `mod:fn/arity` -> `fn`; `fn` or `fn/arity` -> `fn`. */
function leafOf(te: string): string {
  let s = te
  const colon = s.indexOf(":")
  if (colon >= 0) s = s.slice(colon + 1)
  const slash = s.indexOf("/")
  if (slash >= 0) s = s.slice(0, slash)
  return s
}

type RowInfo = {
  id: string
  t: string
  te: string
  tsid: string | null
  ln: number | null
  srcfile: string | null
}

/** Mirrors oracle-erlang-store.ts's `sourceFileOfRow`: the joined symbol's file, else the file-level
 *  row id `<proj>:rel:file:<path>:<te>:<kind>:<ln>` matched against the store's own brain_file paths. */
const PROJECT = (new Database(dbPath, { readonly: true }).prepare("select project_id p from brain_relationship limit 1").get() as any)?.p ?? ""
const REL_PREFIX = `${PROJECT}:rel:${PROJECT}:`
const FILE_PREFIX = `${PROJECT}:rel:file:`
const storedPaths = (
  new Database(dbPath, { readonly: true }).prepare("select relative_path p from brain_file").all() as Array<{ p: string }>
)
  .map((x) => x.p)
  .sort((a, b) => b.length - a.length)
function rowFileOf(r: RowInfo): string {
  if (typeof r.srcfile === "string" && r.srcfile.length > 0) return r.srcfile
  let rest = r.id.startsWith(REL_PREFIX) ? r.id.slice(REL_PREFIX.length) : r.id
  if (rest.startsWith(FILE_PREFIX)) rest = rest.slice(FILE_PREFIX.length)
  for (const p of storedPaths) if (rest.startsWith(p + ":")) return p
  return ""
}

const lineCache = new Map<string, string[] | null>()
function sourceLine(root: string, rel: string, ln: number | null): string | null {
  if (!rel || ln === null || ln === undefined) return null
  if (!lineCache.has(rel)) {
    try {
      lineCache.set(rel, fs.readFileSync(path.join(root, rel), "utf8").split("\n"))
    } catch {
      lineCache.set(rel, null)
    }
  }
  const ls = lineCache.get(rel)
  const n = Number(ln)
  if (!ls || !Number.isFinite(n) || n < 1 || n > ls.length) return null
  return ls[n - 1]!
}

const dbHashBefore = sha256File(dbPath)
const corpusHashBefore = hashTree(corpusSrc)

// Scratch lives under the repo (untracked `.tmp-erlang-falsify-*`) and is removed in the finally block.
const tmp = fs.mkdtempSync(path.join(ROOT, ".tmp-erlang-falsify-"))
console.log(`erlang store-binding oracle falsification`)
console.log(`  store : ${dbPath}`)
console.log(`  corpus: ${corpusSrc}`)
console.log(`  temp  : ${tmp}`)

try {
  // ── 0. BASELINE — the oracle as recorded in DONE-AUDIT / docs/analyzers/erlang.md ──────────────
  const base = runOracle(dbPath, corpusSrc, path.join(tmp, "verdicts-baseline.json"))
  const bl = parseAggregates(base.stdout)
  console.log(`\nBASELINE — oracle output on the original store/corpus:`)
  console.log(
    base.stdout
      .trimEnd()
      .split("\n")
      .slice(0, 12)
      .map((l) => `  ${l}`)
      .join("\n"),
  )
  const baseVerdicts = base.verdicts
  const baseKeys = Object.keys(baseVerdicts)
  const baseOk = baseKeys.filter((k) => baseVerdicts[k] === "ok")
  const baselineMatchesRecord =
    bl.decided === RECORDED.decided &&
    bl.wrong === RECORDED.wrong &&
    bl.withdrawn === RECORDED.withdrawn &&
    bl.arm1 === RECORDED.arm1 &&
    bl.arm2 === RECORDED.arm2 &&
    bl.arm3 === RECORDED.arm3 &&
    bl.arm4 === RECORDED.arm4
  console.log(
    `  baseline: ${bl.wrong} WRONG of ${bl.decided} decided (${bl.rate.toFixed(3)}%), ${bl.withdrawn} WITHDRAWN, ${baseKeys.length} verdicts emitted (${baseOk.length} ok)`,
  )
  console.log(
    `  recorded baseline: ${RECORDED.wrong} WRONG of ${RECORDED.decided} decided · WITHDRAWN ${RECORDED.withdrawn} · ARM 1 ${RECORDED.arm1} · ARM 2 ${RECORDED.arm2} · ARM 3 ${RECORDED.arm3} · ARM 4 ${RECORDED.arm4}`,
  )
  console.log(`  baseline matches record: ${baselineMatchesRecord ? "PASS" : "FAIL"}`)

  // rows from the original store (read-only)
  const rows: RowInfo[] = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
              r.line_number ln,
              (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
                WHERE ss.id = r.source_symbol_id) AS srcfile
         FROM brain_relationship r
        WHERE r.relationship_type = 'calls'
        ORDER BY r.id`,
    )
    .all() as RowInfo[]
  const rowById = new Map(rows.map((r) => [r.id, r]))
  const okRows = baseOk.map((id) => rowById.get(id)).filter((r): r is RowInfo => !!r)
  const isBound = (r: RowInfo): boolean => typeof r.tsid === "string" && r.tsid.length > 0
  const okBound = okRows.filter(isBound)
  const okUnbound = okRows.filter((r) => !isBound(r))
  const armOf = (r: RowInfo): "arm2" | "arm3" => (isBound(r) ? "arm2" : "arm3")
  const armCounts = { arm1: 0, arm2: 0, arm3: 0 }
  for (const r of okRows) armCounts[armOf(r)]++
  console.log(
    `  OK rows: ${baseOk.length} (${okRows.length} resolved in the store) · by stratum: arm1=${armCounts.arm1} arm2=${armCounts.arm2} arm3=${armCounts.arm3} · bound=${okBound.length} · unbound (ARM 3 control rows, not repointable)=${okUnbound.length}`,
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
  let corpusBytes = 0
  {
    const stack = [corpusSrc]
    while (stack.length > 0) {
      const d = stack.pop()!
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name)
        if (e.isDirectory()) stack.push(full)
        else if (e.isFile()) corpusBytes += fs.statSync(full).size
      }
    }
  }
  console.log(`\n  copies: db ${(fs.statSync(dbCopy).size / 1e6).toFixed(0)} MB, corpus x2 (${(corpusBytes / 1e6).toFixed(0)} MB each)`)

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
    const rel = rowFileOf(r)
    if (!rel || r.ln === null || r.ln === undefined) {
      textSkipped.push(r.id)
      continue
    }
    if (sourceLine(corpusSrc, rel, r.ln) === null) {
      textSkipped.push(r.id)
      continue
    }
    textPairs.push({ rid: r.id, rel, ln: Number(r.ln), arm: armOf(r) })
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
  let textUnverifiable = 0
  let textWrong = 0
  for (const p of textPairs) {
    const v = text.verdicts[p.rid]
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
  const tl = parseAggregates(text.stdout)
  const textOk = textPairs.length > 0 && stopped > 0 && textFalse === 0
  console.log(`\nPLANT-TEXT — ${textPairs.length} OK rows whose cited source line was blanked in a corpus copy`)
  console.log(`  stopped reading OK : ${stopped}/${textPairs.length}`)
  console.log(`    (unverifiable=${textUnverifiable} · wrong=${textWrong} · no-longer-decided=${textMissing})`)
  console.log(`  STILL-OK           : ${textFalse}  <- false passes`)
  if (textSkipped.length > 0) console.log(`  skipped (no cited line): ${textSkipped.length}`)
  console.log(`  planted oracle     : DECIDED ${tl.decided} · WRONG ${tl.wrong} (ARM 1 ${tl.arm1} · ARM 2 ${tl.arm2} · ARM 3 ${tl.arm3} · ARM 4 ${tl.arm4})`)
  console.log(`  result             : ${textOk ? "PASS" : "FAIL"}`)

  // ── 4. PLANT-TARGET — repoint OK bound rows at a differently-named declaration (store copy) ────
  const pool = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT s.id, s.name FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.language = 'erlang' ORDER BY s.id`,
    )
    .all() as Array<{ id: string; name: string }>

  const targetPairs: Array<{ rid: string; newId: string; newName: string; origLeaf: string; arm: string }> = []
  const targetSkipped: string[] = []
  let pi = 0
  for (const r of okBound) {
    const rel = rowFileOf(r)
    const line = sourceLine(corpusSrc, rel, r.ln)
    if (!rel || line === null) {
      targetSkipped.push(r.id)
      continue
    }
    const origLeaf = leafOf(r.te ?? "")
    if (origLeaf.length === 0) {
      targetSkipped.push(r.id)
      continue
    }
    let chosen: { id: string; name: string } | null = null
    for (let tries = 0; tries < pool.length; tries++) {
      const cand = pool[pi % pool.length]!
      pi++
      if (cand.id === r.tsid) continue
      if (!cand.name || cand.name === origLeaf) continue
      if (!isIdent(cand.name)) continue
      if (wordOccurs(line, cand.name)) continue // a name the line already contains is not a clean plant
      chosen = cand
      break
    }
    if (!chosen) {
      targetSkipped.push(r.id)
      continue
    }
    targetPairs.push({ rid: r.id, newId: chosen.id, newName: chosen.name, origLeaf, arm: armOf(r) })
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
  console.log(`  planted oracle     : DECIDED ${tgl.decided} · WRONG ${tgl.wrong} (ARM 1 ${tgl.arm1} · ARM 2 ${tgl.arm2} · ARM 3 ${tgl.arm3} · ARM 4 ${tgl.arm4})`)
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

  const passedAll = targetOk && textOk && ctrlOk && originalsUnchanged && baselineMatchesRecord
  console.log("=".repeat(78))
  console.log(
    `FALSIFICATION: ${passedAll ? "PASS" : "FAIL"}  (target=${targetOk ? "PASS" : "FAIL"}, text=${textOk ? "PASS" : "FAIL"}, control=${ctrlOk ? "PASS" : "FAIL"}, baseline=${baselineMatchesRecord ? "PASS" : "FAIL"})`,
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
      withdrawn: bl.withdrawn,
      arms: { arm1: bl.arm1, arm2: bl.arm2, arm3: bl.arm3, arm4: bl.arm4 },
      verdictsEmitted: baseKeys.length,
      ok: baseOk.length,
      okByStratum: armCounts,
      recorded: RECORDED,
      matchesRecord: baselineMatchesRecord,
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
      note: "OK bound rows only: the ok population includes unbound ARM 3 control rows which a repoint cannot touch",
      pass: targetOk,
    },
    plantText: {
      n: textPairs.length,
      stopped,
      wrong: textWrong,
      unverifiable: textUnverifiable,
      noLongerDecided: textMissing,
      falsePasses: textFalse,
      skipped: textSkipped.length,
      pass: textOk,
    },
    controlOpen: { matched: same, of: baseKeys.length, extra: extraKeys, pass: ctrlOk },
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
