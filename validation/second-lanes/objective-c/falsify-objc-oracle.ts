// FALSIFICATION for the objective-c STORE-BINDING oracle (criterion 4, the PLAN's three-arm standard).
//
// LEDGER D12 rules that the registry's falsification triad — not the oracle's printed measurement
// strata — is what criterion 4's arm clause requires. A per-row checker must be shown to be able to
// say something other than OK before its number is recorded. This does that in BOTH directions:
//
//   PLANT-TARGET  take rows the oracle called OK and bound to a symbol, and repoint them at a
//                 declaration with a DIFFERENT name that does not occur on the row's cited source
//                 line. Every one must become WRONG or UNVERIFIABLE; a row that still reads OK is a
//                 FALSE PASS. Rows whose cited line cannot be read are skipped and disclosed.
//
//   PLANT-TEXT    take rows the oracle called OK and blank the source line the verdict reads in a
//                 COPY of the corpus. Every one must stop reading OK; a row that still reads OK is a
//                 FALSE PASS.
//
//   CONTROL-OPEN  an unplanted re-read must reproduce the baseline verdicts exactly.
//
// The oracle is NOT reimplemented here: each arm re-runs `oracle-objc-store.ts` via `--verdicts` on a
// COPY of the store (better-sqlite3 `.backup`) and a COPY of the corpus. The originals are opened
// read-only and never written; their sha256 is recorded before and after and must be unchanged.
//
// ORACLE CONTRACT this file relies on (must hold for the runs below to mean anything):
//   npx tsx validation/second-lanes/objective-c/oracle-objc-store.ts <brain.db> <corpusRoot> [--verdicts <path>]
//   * `--verdicts <path>` writes a JSON object { "<row id>": "ok" | "wrong" | "unverifiable" } with
//     ONE entry per decided row (the store-floor denominator). It does NOT change the printed
//     aggregates, the exit code or the baseline numbers; the flag-parity check below asserts that.
//   * stdout carries a `RAW <n>` line and a `DECIDED <n> ... WRONG <n> ... WITHDRAWN <n>` line whose
//     DECIDED number is the wrong-rate denominator (`2,368` rows here: 2,660 bound − 292 withdrawn).
//     The oracle reads the bound target's name from brain_symbol (the bound symbol), so a
//     plant-target is observable; it reads the row's cited source line from the corpus, so a
//     plant-text is observable.
//   * exit 0 on a clean read; the falsifier fails if the oracle cannot be run or its aggregates
//     cannot be parsed.
//
// This lane's baseline is the store floor: 2,660 bound rows = 2,368 DECIDED + 292 WITHDRAWN (the 292
// self-edge overrides carry the post-index guard bindingPolicy `refused-override-self-edge` and are
// excluded from the wrong rate, separately disclosed). Two non-self rows carrying that policy label
// remain decided and are scored — the oracle decides by verifying the binding, never by the label.
//
// exit 0 = all three arms pass · exit 1 = an arm failed
// usage: npx tsx validation/second-lanes/objective-c/falsify-objc-oracle.ts [brain.db] [corpus root]
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, "../../..")
const ORACLE = path.join(HERE, "oracle-objc-store.ts")
const TSX_CLI = path.join(ROOT, "node_modules/tsx/dist/cli.mjs")
const OUT = path.join(HERE, "FALSIFICATION.json")

const dbPath =
  process.argv[2] ??
  path.join(ROOT, ".tmp-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db")
const corpusSrc = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/afnetworking"

// The recorded store-of-record baseline (oracle-objc-store.out.txt, DONE-AUDIT / docs/analyzers/objective-c.md).
// `wrong` is filled from the oracle's recorded run once the oracle file is in the lane.
const RECORDED = { raw: 2660, decided: 2368, wrong: 0, withdrawn: 292 }

type Verdict = "ok" | "wrong" | "unverifiable"

// ── character-scan helpers (no regex literals, lane rule) ──────────────────────────────────────────
function readDigits(s: string, from: number): { value: number; end: number } | null {
  let i = from
  while (i < s.length && s[i] === " ") i++
  let v = 0
  let n = 0
  for (; i < s.length; i++) {
    const c = s[i]!
    if (c >= "0" && c <= "9") {
      v = v * 10 + (c.charCodeAt(0) - 48)
      n++
    } else break
  }
  if (n === 0) return null
  return { value: v, end: i }
}
/** first integer after `marker` at/after `from` in `line`. */
function intAfter(line: string, marker: string, from = 0): number | null {
  const at = line.indexOf(marker, from)
  if (at < 0) return null
  const r = readDigits(line, at + marker.length)
  return r ? r.value : null
}
function lineWith(text: string, marker: string): string | null {
  for (const l of text.split("\n")) if (l.indexOf(marker) >= 0) return l
  return null
}
/** Rate token after `wrong-rate `, kept as text (a lane may print `N/2,368%` or a percent). */
function rateAfter(line: string, marker: string): string {
  const at = line.indexOf(marker)
  if (at < 0) return ""
  let i = at + marker.length
  while (i < line.length && line[i] === " ") i++
  let out = ""
  for (; i < line.length; i++) {
    const c = line[i]!
    if (c === " " || c === "·" || c === "|") break
    out += c
  }
  return out
}

type Aggregates = { raw: number; decided: number; wrong: number; withdrawn: number; rate: string }

function parseAggregates(stdout: string): Aggregates {
  const rawLine = lineWith(stdout, "RAW ")
  const decLine = lineWith(stdout, "DECIDED ")
  if (!rawLine || !decLine) throw new Error(`could not parse oracle aggregate (RAW/DECIDED lines missing):\n${stdout}`)
  const raw = intAfter(rawLine, "RAW ")
  const decided = intAfter(decLine, "DECIDED ")
  const dPos = decLine.indexOf("DECIDED ")
  const wrong = intAfter(decLine, " WRONG ", dPos)
  const rate = rateAfter(decLine, "wrong-rate ", dPos)
  let withdrawn = intAfter(decLine, " WITHDRAWN ", dPos)
  if (withdrawn === null) {
    // tolerate a separate `WITHDRAWN 292` trailing line
    for (const l of stdout.split("\n")) {
      const w = intAfter(l, "WITHDRAWN ")
      if (w !== null) {
        withdrawn = w
        break
      }
    }
  }
  if (raw === null || decided === null || wrong === null || withdrawn === null) {
    throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  }
  return { raw, decided, wrong, withdrawn, rate }
}


function runOracle(db: string, corpus: string, verdictOut: string | null): { stdout: string; verdicts: Record<string, Verdict> } {
  const args = [TSX_CLI, ORACLE, db, corpus]
  if (verdictOut) args.push("--verdicts", verdictOut)
  const stdout = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  const verdicts: Record<string, Verdict> = verdictOut
    ? (JSON.parse(fs.readFileSync(verdictOut, "utf8")) as Record<string, Verdict>)
    : {}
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
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_")

/** `name` occurs in `line` bounded by non-identifier characters. */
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

// ── row population (same file-attribution rule as the lane: the source symbol's file, else the
// path parsed from the file-level row id `<proj>:rel:file:<path>:<target>:<type>:<line>`) ─────────
const PROJECT =
  (new Database(dbPath, { readonly: true }).prepare("select project_id p from brain_relationship limit 1").get() as any)?.p ?? ""
const REL_PREFIX = `${PROJECT}:rel:${PROJECT}:`
const FILE_PREFIX = `${PROJECT}:rel:file:`
const storedPaths = (
  new Database(dbPath, { readonly: true }).prepare("select relative_path p from brain_file").all() as Array<{ p: string }>
)
  .map((x) => x.p)
  .sort((a, b) => b.length - a.length)

type RowInfo = { id: string; t: string; te: string; tsid: string | null; ln: number | null; srcfile: string | null }

function rowFileOf(r: RowInfo): string {
  if (typeof r.srcfile === "string" && r.srcfile.length > 0) return r.srcfile
  let rest = r.id.startsWith(REL_PREFIX) ? r.id.slice(REL_PREFIX.length) : r.id
  if (rest.startsWith(FILE_PREFIX)) rest = rest.slice(FILE_PREFIX.length)
  for (const p of storedPaths) if (rest.startsWith(p + ":")) return p
  return ""
}

const lineCache = new Map<string, string[] | null>()
function corpusLines(root: string, rel: string): string[] | null {
  if (!rel) return null
  const key = root + "\0" + rel
  if (!lineCache.has(key)) {
    try {
      lineCache.set(key, fs.readFileSync(path.join(root, rel), "utf8").split("\n"))
    } catch {
      lineCache.set(key, null)
    }
  }
  return lineCache.get(key) ?? null
}
function sourceLine(root: string, rel: string, ln: number | null): string | null {
  if (!rel || ln === null || ln === undefined) return null
  const ls = corpusLines(root, rel)
  if (!ls) return null
  const n = Number(ln)
  if (!Number.isFinite(n) || n < 1 || n > ls.length) return null
  return ls[n - 1]!
}

/** the name the row's `target_external` leaf claims (module prefix stripped, e.g. `Ns.fn` -> `fn`). */
function leafOf(te: string): string {
  let s = te
  const colon = s.indexOf(":")
  if (colon >= 0) s = s.slice(0, colon)
  const dot = s.lastIndexOf(".")
  if (dot >= 0) s = s.slice(dot + 1)
  return s
}

const dbHashBefore = sha256File(dbPath)
const corpusHashBefore = hashTree(corpusSrc)

// Scratch lives under the repo (untracked `.tmp-objc-falsify-*`) and is removed in the finally block.
const tmp = fs.mkdtempSync(path.join(ROOT, ".tmp-objc-falsify-"))
console.log(`objective-c store-binding oracle falsification`)
console.log(`  store : ${dbPath}`)
console.log(`  corpus: ${corpusSrc}`)
console.log(`  temp  : ${tmp}`)

try {
  // ── 0. BASELINE — the oracle as recorded in DONE-AUDIT / docs/analyzers/objective-c.md ─────────
  const base = runOracle(dbPath, corpusSrc, path.join(tmp, "verdicts-baseline.json"))
  const bl = parseAggregates(base.stdout)
  console.log(`\nBASELINE — oracle output on the original store/corpus:`)
  console.log(
    base.stdout
      .trimEnd()
      .split("\n")
      .slice(0, 14)
      .map((l) => `  ${l}`)
      .join("\n"),
  )
  const baseVerdicts = base.verdicts
  const baseKeys = Object.keys(baseVerdicts)
  const baseOk = baseKeys.filter((k) => baseVerdicts[k] === "ok")
  const baseWrong = baseKeys.filter((k) => baseVerdicts[k] === "wrong")
  const baseUnverifiable = baseKeys.filter((k) => baseVerdicts[k] === "unverifiable")
  const baselineMatchesRecord =
    bl.raw === RECORDED.raw &&
    bl.decided === RECORDED.decided &&
    bl.wrong === RECORDED.wrong &&
    bl.withdrawn === RECORDED.withdrawn &&
    baseKeys.length === bl.decided
  console.log(
    `  baseline: ${bl.wrong} WRONG of ${bl.decided} decided (${bl.rate}), ${bl.withdrawn} WITHDRAWN, ${baseKeys.length} verdicts emitted (${baseOk.length} ok, ${baseUnverifiable.length} unverifiable)`,
  )
  console.log(
    `  recorded baseline: RAW ${RECORDED.raw} · ${RECORDED.wrong} WRONG of ${RECORDED.decided} decided · WITHDRAWN ${RECORDED.withdrawn}`,
  )
  console.log(`  baseline matches record: ${baselineMatchesRecord ? "PASS" : "FAIL"}`)

  // flag parity: `--verdicts` must not change the printed aggregates
  const plain = runOracle(dbPath, corpusSrc, null)
  const pl = parseAggregates(plain.stdout)
  const flagParity =
    pl.raw === bl.raw && pl.decided === bl.decided && pl.wrong === bl.wrong && pl.withdrawn === bl.withdrawn
  console.log(`\nFLAG PARITY — same store/corpus read without --verdicts`)
  console.log(
    `  with flag  : RAW ${bl.raw} · DECIDED ${bl.decided} · WRONG ${bl.wrong} · WITHDRAWN ${bl.withdrawn}`,
  )
  console.log(
    `  without    : RAW ${pl.raw} · DECIDED ${pl.decided} · WRONG ${pl.wrong} · WITHDRAWN ${pl.withdrawn}`,
  )
  console.log(`  result     : ${flagParity ? "PASS" : "FAIL"}`)

  // rows from the original store (read-only)
  const rows: RowInfo[] = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
              r.line_number ln,
              (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
                WHERE ss.id = r.source_symbol_id) AS srcfile
         FROM brain_relationship r
        WHERE r.target_symbol_id IS NOT NULL
        ORDER BY r.id`,
    )
    .all() as RowInfo[]
  const rowById = new Map(rows.map((r) => [r.id, r]))
  const okRows = baseOk.map((id) => rowById.get(id)).filter((r): r is RowInfo => !!r)
  const isBound = (r: RowInfo): boolean => typeof r.tsid === "string" && r.tsid.length > 0
  const okBound = okRows.filter(isBound)
  const okUnbound = okRows.filter((r) => !isBound(r))
  console.log(
    `  OK rows: ${baseOk.length} (${okRows.length} resolved in the store) · bound=${okBound.length} · unbound=${okUnbound.length}`,
  )

  // ── 1. copies — a 1:1 store copy (SQLite backup) and two corpus copies ────────────────────────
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

  // ── 2. CONTROL-OPEN — unplanted re-read must reproduce the baseline exactly ───────────────────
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

  // ── 3. PLANT-TEXT — blank the source line each OK verdict reads (corpus copy only) ────────────
  const textPairs: Array<{ rid: string; rel: string; ln: number; t: string }> = []
  const textSkipped: string[] = []
  for (const r of okRows) {
    const rel = rowFileOf(r)
    if (!rel || r.ln === null || r.ln === undefined || sourceLine(corpusSrc, rel, r.ln) === null) {
      textSkipped.push(r.id)
      continue
    }
    textPairs.push({ rid: r.id, rel, ln: Number(r.ln), t: r.t })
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
  const textOk = textPairs.length > 0 && stopped === textPairs.length && textFalse === 0
  console.log(`\nPLANT-TEXT — ${textPairs.length} OK rows whose cited source line was blanked in a corpus copy`)
  console.log(`  stopped reading OK : ${stopped}/${textPairs.length}`)
  console.log(`    (wrong=${textWrong} · unverifiable=${textUnverifiable} · no-longer-decided=${textMissing})`)
  console.log(`  STILL-OK           : ${textFalse}  <- false passes`)
  if (textSkipped.length > 0) console.log(`  skipped (no cited line): ${textSkipped.length}`)
  console.log(
    `  planted oracle     : RAW ${tl.raw} · DECIDED ${tl.decided} · WRONG ${tl.wrong} · WITHDRAWN ${tl.withdrawn}`,
  )
  console.log(`  result             : ${textOk ? "PASS" : "FAIL"}`)

  // ── 4. PLANT-TARGET — repoint OK bound rows at a differently-named declaration (store copy) ──
  const pool = new Database(dbPath, { readonly: true })
    .prepare(
      `SELECT s.id, s.name, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.language = 'objective-c' ORDER BY f.relative_path, s.line_start, s.id`,
    )
    .all() as Array<{ id: string; name: string; p: string }>

  const targetPairs: Array<{
    rid: string
    newId: string
    newName: string
    origLeaf: string
    t: string
    rel: string
  }> = []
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
    // two passes: prefer a candidate declared in ANOTHER file (so a same-file exports/contains
    // check cannot pass by coincidence); fall back to any clean differently-named declaration.
    let chosen: { id: string; name: string; p: string } | null = null
    for (let pass = 0; pass < 2 && !chosen; pass++) {
      const start = pi
      for (let tries = 0; tries < pool.length; tries++) {
        const cand = pool[(start + tries) % pool.length]!
        if (cand.id === r.tsid) continue
        if (!cand.name || cand.name === origLeaf) continue
        if (!isIdent(cand.name)) continue
        if (pass === 0 && cand.p === rel) continue
        if (wordOccurs(line, cand.name)) continue
        chosen = cand
        pi = (start + tries + 1) % pool.length
        break
      }
    }
    if (!chosen) {
      targetSkipped.push(r.id)
      continue
    }
    targetPairs.push({ rid: r.id, newId: chosen.id, newName: chosen.name, origLeaf, t: r.t, rel })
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
  const targetByType: Record<string, { n: number; caught: number; refused: number; falsePass: number; missing: number }> = {}
  for (const p of targetPairs) {
    const v = target.verdicts[p.rid]
    const b = (targetByType[p.t] ??= { n: 0, caught: 0, refused: 0, falsePass: 0, missing: 0 })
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
    targetPairs.length > 0 && targetFalse === 0 && caught + refused + targetMissing === targetPairs.length
  console.log(`\nPLANT-TARGET — ${targetPairs.length} OK bound rows repointed at a DIFFERENT-NAMED declaration in a store copy`)
  console.log(`  rows updated       : ${changed}`)
  console.log(`  caught-as-WRONG    : ${caught}/${targetPairs.length}`)
  console.log(`  refused-as-UNVERIFIABLE: ${refused}  (a refusal to vouch — counted as caught: not-ok = ${caught + refused})`)
  console.log(`  not-ok (caught + refused): ${caught + refused}/${targetPairs.length}`)
  console.log(`  STILL-OK           : ${targetFalse}  <- false passes`)
  if (targetMissing > 0) console.log(`  no-verdict         : ${targetMissing}`)
  if (targetSkipped.length > 0) console.log(`  skipped (no candidate/line): ${targetSkipped.length}`)
  console.log(
    `  by type            : ${Object.entries(targetByType)
      .map(([k, x]) => `${k} n=${x.n} caught=${x.caught} refused=${x.refused} falsePass=${x.falsePass}`)
      .join(" · ")}`,
  )
  console.log(
    `  planted oracle     : RAW ${tgl.raw} · DECIDED ${tgl.decided} · WRONG ${tgl.wrong} · WITHDRAWN ${tgl.withdrawn}`,
  )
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
      raw: bl.raw,
      decided: bl.decided,
      wrong: bl.wrong,
      rate: bl.decided === 0 ? 0 : bl.wrong / bl.decided,
      ratePrinted: bl.rate,
      withdrawn: bl.withdrawn,
      verdictsEmitted: baseKeys.length,
      ok: baseOk.length,
      wrongVerdicts: baseWrong.length,
      unverifiable: baseUnverifiable.length,
      recorded: RECORDED,
      matchesRecord: baselineMatchesRecord,
      flagParity,
    },
    plantTarget: {
      n: targetPairs.length,
      caught,
      refused,
      notOk: caught + refused,
      falsePasses: targetFalse,
      noVerdict: targetMissing,
      skipped: targetSkipped.length,
      rowsUpdated: changed,
      byType: targetByType,
      unboundOkRowsNotRepointable: okUnbound.length,
      note: "OK bound rows only; a candidate declared in another file is preferred, a clean differently-named declaration is required, and the candidate name must not occur on the row's cited source line",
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
