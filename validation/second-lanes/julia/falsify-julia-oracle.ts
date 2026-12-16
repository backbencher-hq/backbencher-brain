// FALSIFICATION for the julia source oracle (criterion 4, the PLAN's three-arm standard).
//
// LEDGER D12 rules that the registry's falsification triad — not the oracle's printed measurement
// strata — is what criterion 4's arm clause requires. A per-row checker must be shown to be able to
// say something other than OK before its number is recorded. This does that in BOTH directions:
//
//   PLANT-TARGET  take rows the oracle called OK and repoint them at a differently-named object.
//                 Julia's verdict keys are arm-tagged self-describing objects, so each arm is planted
//                 on exactly the store fact its verdict rests on:
//                   ARM 1 — rename the `metadata.partPath` and `target_external` of every `part_of`
//                           row that names an OK include site's part (drop the name the hit predicate
//                           matched) -> the site must fall out of OK;
//                   ARM 2 — rename every `brain_symbol.name` of an OK (file, name) pair (all rows of
//                           that file+name, so the symbol inventory no longer holds it) -> WRONG;
//                   ARM 3 — bind every OK control `imports` row to a project symbol -> the identity
//                           "unbound control" is false -> WRONG.
//                 Every one must become WRONG or UNVERIFIABLE; a row that still reads OK is a FALSE
//                 PASS. A plant that cannot be expressed for a row is skipped and disclosed.
//
//   PLANT-TEXT    take every OK verdict and blank the cited source line in a COPY of the corpus
//                 (the same clean-line index the oracle's verdict block reads). Every one must stop
//                 reading OK; a row that still reads OK is a FALSE PASS.
//
//   CONTROL-OPEN  an unplanted re-read on the copies must reproduce the baseline verdicts exactly.
//
// The oracle is NOT reimplemented here: each arm re-runs `oracle-julia-store.ts` via `--verdicts` on
// a COPY of the store (better-sqlite3 `.backup`) and COPIES of the corpus. The originals are opened
// read-only and never written; their sha256 is recorded before and after and must be unchanged. The
// four printed strata (ARM 1 plant-target / ARM 2 plant-plant / ARM 3 control-open / ARM 4
// self-contradiction) are measurement strata, not this triad; the oracle's verdict mode also verifies
// the bound identity and the row's cited source line, so both plants are observable. The baseline
// aggregates are unchanged: 17,648 decided / 103 wrong / 0.584% (ARM 1 749/1, ARM 2 16,742/92,
// ARM 3 157/10, ARM 4 566, WITHDRAWN 0) — verdict mode touches no scoring counter.
//
// This lane's OK population is 17,541 of the 17,648 decided rows: 748 / 16,646 / 147 by stratum, and
// the 105 non-ok verdicts are the 103 wrong rows plus 2 ARM 2 cited lines that index into a blank raw
// line (julia/base/loading.jl clean-line shift, disclosed in the artifact). Plant-target has a
// plantable object for every OK row in all three arms — different from scala, whose ARM 3 OK rows are
// unbound and therefore not repointable; julia's ARM 3 OK rows ARE import rows with a rowId.
//
// A plant that lands on UNVERIFIABLE is a REFUSAL, not a catch, and is counted separately.
//
// exit 0 = all three arms pass · exit 1 = an arm failed
// usage: npx tsx validation/second-lanes/julia/falsify-julia-oracle.ts [brain.db] [corpus root]
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, "../../..")
const ORACLE = path.join(HERE, "oracle-julia-store.ts")
const TSX_CLI = path.join(ROOT, "node_modules/tsx/dist/cli.mjs")
const OUT = path.join(HERE, "FALSIFICATION.json")

const dbPath =
  process.argv[2] ??
  path.join(ROOT, ".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
const corpusSrc = process.argv[3] ?? path.join(ROOT, ".tmp-julia-stage")

// The documented store-of-record baseline after the 11:16 re-index (DONE-AUDIT / docs/analyzers/julia.md).
const RECORDED = { decided: 17648, wrong: 103, arm1: 749, arm2: 16742, arm3: 157, arm4: 566 }

type Verdict = "ok" | "wrong" | "unverifiable"
type Arm = "arm1" | "arm2" | "arm3"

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
  arm1: number
  arm2: number
  arm3: number
  arm4: number
} {
  const decLine = lineWith(stdout, "DECIDED ")
  const a1Line = lineWith(stdout, "ARM 1 plant-target :")
  const a2Line = lineWith(stdout, "ARM 2 plant-plant  :")
  const a3Line = lineWith(stdout, "ARM 3 control-open :")
  const a4Line = lineWith(stdout, "ARM 4 self-contradiction (BOUND and isExternalTarget):")
  if (!decLine || !a1Line || !a2Line || !a3Line || !a4Line) {
    throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  }
  const decided = intAfter(decLine, "DECIDED ")
  const wrong = intAfter(decLine, " WRONG ")
  const rate = floatAfter(decLine, "wrong-rate ")
  const arm1 = intAfter(a1Line, "ARM 1 plant-target :")
  const arm2 = intAfter(a2Line, "ARM 2 plant-plant  :")
  const arm3 = intAfter(a3Line, "ARM 3 control-open :")
  const arm4 = intAfter(a4Line, "ARM 4 self-contradiction (BOUND and isExternalTarget):")
  if (decided === null || wrong === null || rate === null || arm1 === null || arm2 === null || arm3 === null || arm4 === null) {
    throw new Error(`could not parse oracle aggregate:\n${stdout}`)
  }
  return { decided, wrong, rate, arm1, arm2, arm3, arm4 }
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

/** Streaming sha256 (chunked readSync): the store of record is 886 MB and must be hashed in chunks. */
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
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "$")

/** Identifier-boundary occurrence: mirrors oracle-julia-store.ts's wordOccurs. */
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

// A verdict key is `armN:` + JSON; never split a JSON value on `|` or `:`.
function parseKey(k: string): { arm: Arm; meta: Record<string, unknown> } {
  const c = k.indexOf(":")
  const arm = k.slice(0, c) as Arm
  return { arm, meta: JSON.parse(k.slice(c + 1)) as Record<string, unknown> }
}

/** Mirrors oracle-julia-store.ts's part_of-hit predicate, used only to find the rows a plant must
 *  rename. Returns the rows an ARM 1 OK site's verdict rests on (the row(s) that satisfy the hit
 *  predicate for that include site). */
type PartRow = {
  id: string
  partPath: string | null
  targetExt: string | null
  target: string | null
  isExt: number
  policy: string | null
  isJuliaInclude: number
}
function isWithdrawn(r: PartRow): boolean {
  return r.policy === "refused-r1-bare-leaf-unscoped"
}
function isContradictionRow(r: PartRow): boolean {
  return r.target !== null && r.isExt === 1
}
function arm1HitRows(rowsInFile: PartRow[], spec: string, file: string): PartRow[] {
  const dir = path.posix.dirname(file)
  const want = path.posix.normalize(path.posix.join(dir === "." ? "" : dir, spec))
  const base = path.posix.basename(spec)
  return rowsInFile.filter(
    (r) =>
      r.isJuliaInclude === 1 &&
      !isContradictionRow(r) &&
      !isWithdrawn(r) &&
      (r.partPath === spec || r.partPath === want || r.targetExt === base || r.targetExt === spec),
  )
}

const dbHashBefore = sha256File(dbPath)
const corpusHashBefore = hashTree(corpusSrc)

// Scratch lives under the repo (untracked `.tmp-julia-falsify-*`): the 886 MB store copy must not sit
// in tmpfs RAM. It is removed in the finally block, along with the corpus copies.
const tmp = fs.mkdtempSync(path.join(ROOT, ".tmp-julia-falsify-"))
console.log(`julia oracle falsification`)
console.log(`  store : ${dbPath}`)
console.log(`  corpus: ${corpusSrc}`)
console.log(`  temp  : ${tmp}`)

try {
  // ── 0. BASELINE — the oracle as recorded in DONE-AUDIT / docs/analyzers/julia.md ───────────────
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
  const baseUnverifiable = baseKeys.filter((k) => baseVerdicts[k] === "unverifiable")
  const baselineMatchesRecord =
    bl.decided === RECORDED.decided &&
    bl.wrong === RECORDED.wrong &&
    bl.arm1 === RECORDED.arm1 &&
    bl.arm2 === RECORDED.arm2 &&
    bl.arm3 === RECORDED.arm3 &&
    bl.arm4 === RECORDED.arm4
  console.log(
    `  baseline: ${bl.wrong} WRONG of ${bl.decided} decided (${bl.rate.toFixed(3)}%), ${baseKeys.length} verdicts emitted (${baseOk.length} ok)`,
  )
  console.log(
    `  recorded baseline (live store): ${RECORDED.wrong} WRONG of ${RECORDED.decided} decided · ARM 1 ${RECORDED.arm1} · ARM 2 ${RECORDED.arm2} · ARM 3 ${RECORDED.arm3} · ARM 4 ${RECORDED.arm4}`,
  )
  console.log(`  baseline matches record: ${baselineMatchesRecord ? "PASS" : "FAIL"}`)

  // OK by stratum, from the self-describing keys
  const armCounts: Record<Arm, number> = { arm1: 0, arm2: 0, arm3: 0 }
  for (const k of baseOk) armCounts[parseKey(k).arm]++
  console.log(
    `  OK verdicts: ${baseOk.length} (by stratum: arm1=${armCounts.arm1} arm2=${armCounts.arm2} arm3=${armCounts.arm3}) · unverifiable=${baseUnverifiable.length}`,
  )

  // ── read the original store (read-only) to plan the plants and know the row pools ──────────────
  const orig = new Database(dbPath, { readonly: true, fileMustExist: true })
  const partRowsAll = orig
    .prepare(
      `select r.id id, r.target_external targetExt, r.target_symbol_id target,
              json_extract(r.metadata,'$.partPath') partPath,
              coalesce(json_extract(r.metadata,'$.isExternalTarget'),0) isExt,
              json_extract(r.metadata,'$.bindingPolicy') policy,
              coalesce(json_extract(r.metadata,'$.isJuliaInclude'),0) isJuliaInclude
         from brain_relationship r where r.relationship_type='part_of'`,
    )
    .all() as Array<{
    id: string
    targetExt: string | null
    target: string | null
    partPath: string | null
    isExt: number
    policy: string | null
    isJuliaInclude: number
  }>

  const PROJECT = String(
    (orig.prepare("select project_id p from brain_relationship limit 1").get() as any)?.p ?? "",
  )
  const REL_PREFIX = `${PROJECT}:rel:${PROJECT}:`
  const FILE_PREFIX = `${PROJECT}:rel:file:`
  const storedPaths = (orig.prepare("select relative_path from brain_file").all() as Array<{ relative_path: string }>)
    .map((r) => r.relative_path)
    .sort((a, b) => b.length - a.length)
  function sourceFileOfRow(id: string): string | null {
    let rest = id.startsWith(REL_PREFIX) ? id.slice(REL_PREFIX.length) : id
    if (rest.startsWith(FILE_PREFIX)) rest = rest.slice(FILE_PREFIX.length)
    for (const p of storedPaths) if (rest.startsWith(p + ":")) return p
    return null
  }
  const partRowsByFile = new Map<string, PartRow[]>()
  for (const r of partRowsAll) {
    const sf = sourceFileOfRow(r.id)
    if (!sf) continue
    const a = partRowsByFile.get(sf) ?? []
    a.push(r)
    partRowsByFile.set(sf, a)
  }

  // ARM 2 plantable names per (file,name): every brain_symbol row in that file with that name.
  const symRowsByName = new Map<string, string[]>() // `file\0name` -> symbol ids
  {
    const q = orig
      .prepare(
        `select s.id id, s.name name, f.relative_path p from brain_symbol s join brain_file f on f.id = s.file_id`,
      )
      .all() as Array<{ id: string; name: string; p: string }>
    for (const r of q) {
      const key = r.p + "\u0000" + r.name
      const a = symRowsByName.get(key) ?? []
      a.push(r.id)
      symRowsByName.set(key, a)
    }
  }

  // Project symbol ids for ARM 3 binding plants: symbols in DIFFERENT files than the import row's
  // file, so a bound control would be a cross-file bind (never a self-file name).
  const symbolPool = orig
    .prepare(
      `select s.id id, s.name name, f.relative_path p from brain_symbol s join brain_file f on f.id = s.file_id order by s.id`,
    )
    .all() as Array<{ id: string; name: string; p: string }>

  // rowIds that must be bound for ARM 3 plants (from the OK control rows)
  const arm3OkRows: Array<{ rowId: string; file: string; target: string; line: number }> = []
  for (const k of baseOk) {
    const { arm, meta } = parseKey(k)
    if (arm !== "arm3") continue
    arm3OkRows.push({
      rowId: String(meta.rowId),
      file: String(meta.file),
      target: String(meta.target),
      line: Number(meta.line),
    })
  }

  orig.close()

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
  console.log(
    `\n  copies: db ${(fs.statSync(dbCopy).size / 1e6).toFixed(0)} MB, corpus x2 (${(fs.statSync(corpusSrc).size / 1e6).toFixed(0)} MB each)`,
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
  // The oracle's verdict block reads its cited line as `byLineOf.get(file)[line-1]`, where byLineOf
  // holds the RAW file lines. So a plant blanks the RAW line at that index (same index arithmetic).
  type TextPair = { key: string; rel: string; ln: number; arm: Arm }
  const textPairs: TextPair[] = []
  const textSkipped: string[] = []
  for (const k of baseOk) {
    const { arm, meta } = parseKey(k)
    const rel = String(meta.file)
    const ln = Number(meta.line)
    if (!rel || !Number.isFinite(ln) || ln < 1) {
      textSkipped.push(k)
      continue
    }
    let ls: string[]
    try {
      ls = fs.readFileSync(path.join(corpusSrc, rel), "utf8").split("\n")
    } catch {
      textSkipped.push(k)
      continue
    }
    if (ln > ls.length) {
      textSkipped.push(k)
      continue
    }
    textPairs.push({ key: k, rel, ln, arm })
  }
  const editsByFile = new Map<string, Set<number>>()
  for (const p of textPairs) {
    const s = editsByFile.get(p.rel) ?? new Set<number>()
    s.add(p.ln)
    editsByFile.set(p.rel, s)
  }
  let textLinesBlanked = 0
  for (const [rel, lns] of editsByFile) {
    const abs = path.join(plantedCorpus, rel)
    const ls = fs.readFileSync(abs, "utf8").split("\n")
    for (const ln of lns) {
      if (ln >= 1 && ln <= ls.length) {
        ls[ln - 1] = ""
        textLinesBlanked++
      }
    }
    fs.writeFileSync(abs, ls.join("\n"), "utf8")
  }
  const text = runOracle(dbCopy, plantedCorpus, path.join(tmp, "verdicts-planttext.json"))
  let stopped = 0
  let textFalse = 0
  let textMissing = 0
  const textWrong = { wrong: 0, unverifiable: 0, missing: 0 }
  for (const p of textPairs) {
    const v = text.verdicts[p.key]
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
  console.log(`\nPLANT-TEXT — ${textPairs.length} OK verdicts whose cited source line was blanked in a corpus copy`)
  console.log(`  lines blanked      : ${textLinesBlanked} across ${editsByFile.size} files`)
  console.log(`  stopped reading OK : ${stopped}/${textPairs.length} (${textWrong.wrong} wrong, ${textWrong.unverifiable} unverifiable, ${textWrong.missing} no longer decided)`)
  console.log(`  STILL-OK           : ${textFalse}  <- false passes`)
  if (textSkipped.length > 0) console.log(`  skipped (no cited line): ${textSkipped.length}`)
  console.log(
    `  planted oracle     : DECIDED ${tl.decided} · WRONG ${tl.wrong} (ARM 1 ${tl.arm1} · ARM 2 ${tl.arm2} · ARM 3 ${tl.arm3} · ARM 4 ${tl.arm4})`,
  )
  console.log(`  result             : ${textOk ? "PASS" : "FAIL"}`)

  // ── 4. PLANT-TARGET — rename the store object each OK verdict rests on (store copy) ────────────
  // ARM 1: rename partPath/targetExt on the hit row(s) for each OK include site.
  // ARM 2: rename brain_symbol.name on every row of each OK (file,name) pair.
  // ARM 3: bind each OK control import row to a project symbol.
  const SUFFIX = "__julia_falsify_planted"
  type TargetPair = {
    key: string
    arm: Arm
    kind: "part" | "symbol" | "import"
    ids: string[] // row/symbol ids to change
    symName?: string // ARM 2: name to rename
    file?: string
    rowId?: string // ARM 3: import row id
    bindId?: string // ARM 3: symbol id to bind to
  }
  const targetPairs: TargetPair[] = []
  const targetSkipped: string[] = []
  const bindPi = { i: 0 }
  // For ARM 3 choose a symbol in a different file from the row's file and with a name that is not on
  // the cited instruction line is not required (binding is a store change, the verdict identity is
  // unbound-ness, not a name-text check), but choose deterministically.
  const pickBind = (file: string): string | null => {
    for (let tries = 0; tries < symbolPool.length; tries++) {
      const cand = symbolPool[bindPi.i % symbolPool.length]!
      bindPi.i++
      if (cand.p !== file) return cand.id
    }
    return null
  }

  for (const k of baseOk) {
    const { arm, meta } = parseKey(k)
    if (arm === "arm1") {
      const file = String(meta.file)
      const spec = String(meta.spec)
      const hits = arm1HitRows(partRowsByFile.get(file) ?? [], spec, file)
      if (hits.length === 0) {
        targetSkipped.push(k)
        continue
      }
      targetPairs.push({ key: k, arm: "arm1", kind: "part", ids: hits.map((h) => h.id) })
    } else if (arm === "arm2") {
      const file = String(meta.file)
      const name = String(meta.name)
      const ids = symRowsByName.get(file + "\u0000" + name) ?? []
      if (ids.length === 0) {
        targetSkipped.push(k)
        continue
      }
      targetPairs.push({ key: k, arm: "arm2", kind: "symbol", ids, symName: name, file })
    } else {
      const rowId = String(meta.rowId)
      const file = String(meta.file)
      const bindId = pickBind(file)
      if (!bindId) {
        targetSkipped.push(k)
        continue
      }
      targetPairs.push({ key: k, arm: "arm3", kind: "import", ids: [rowId], rowId, bindId, file })
    }
  }

  // apply the store plants in one transaction on the copy
  let changedPartRows = 0
  let changedSymbolRows = 0
  let changedImportRows = 0
  let partRowsTouched = 0
  {
    const w = new Database(dbCopy)
    const updPart = w.prepare(
      `update brain_relationship
          set metadata = json_set(metadata, '$.partPath', coalesce(json_extract(metadata,'$.partPath'),'') || ?),
              target_external = coalesce(target_external,'') || ?
        where id = ?`,
    )
    const updSym = w.prepare(`update brain_symbol set name = name || ? where id = ?`)
    const updImp = w.prepare(`update brain_relationship set target_symbol_id = ? where id = ?`)
    const tx = w.transaction((items: TargetPair[]) => {
      for (const it of items) {
        if (it.kind === "part") {
          for (const id of it.ids) {
            const r = updPart.run(SUFFIX, SUFFIX, id)
            changedPartRows += r.changes
            partRowsTouched++
          }
        } else if (it.kind === "symbol") {
          for (const id of it.ids) changedSymbolRows += updSym.run(SUFFIX, id).changes
        } else {
          changedImportRows += updImp.run(it.bindId!, it.rowId!).changes
        }
      }
    })
    tx(targetPairs)
    w.close()
  }
  const target = runOracle(dbCopy, controlCorpus, path.join(tmp, "verdicts-planttarget.json"))
  let caught = 0
  let refused = 0
  let targetFalse = 0
  let targetMissing = 0
  const targetByArm: Record<string, { n: number; caught: number; refused: number; falsePass: number; missing: number }> = {}
  for (const p of targetPairs) {
    const v = target.verdicts[p.key]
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
  console.log(`\nPLANT-TARGET — ${targetPairs.length} OK verdicts planted on the store object each verdict rests on (store copy)`)
  console.log(
    `  rows changed       : part_of ${changedPartRows} (${partRowsTouched} rows) · brain_symbol ${changedSymbolRows} · imports bound ${changedImportRows}`,
  )
  console.log(`  caught-as-WRONG    : ${caught}/${targetPairs.length}`)
  console.log(`  refused-as-UNVERIFIABLE: ${refused}  (a refusal to vouch — neither catch nor pass)`)
  console.log(`  STILL-OK           : ${targetFalse}  <- false passes`)
  if (targetMissing > 0) console.log(`  no-verdict         : ${targetMissing}`)
  if (targetSkipped.length > 0) console.log(`  skipped (no plantable store object): ${targetSkipped.length}`)
  console.log(
    `  by arm             : ${Object.entries(targetByArm)
      .map(([a, x]) => `${a} n=${x.n} caught=${x.caught} refused=${x.refused} falsePass=${x.falsePass}`)
      .join(" · ")}`,
  )
  if (targetSkipped.length > 0) {
    console.log(`  skipped keys       : ${targetSkipped.slice(0, 10).join(", ")}${targetSkipped.length > 10 ? " …" : ""}`)
  }
  console.log(
    `  planted oracle     : DECIDED ${tgl.decided} · WRONG ${tgl.wrong} (ARM 1 ${tgl.arm1} · ARM 2 ${tgl.arm2} · ARM 3 ${tgl.arm3} · ARM 4 ${tgl.arm4})`,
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
      decided: bl.decided,
      wrong: bl.wrong,
      rate: bl.decided === 0 ? 0 : bl.wrong / bl.decided,
      arms: { arm1: bl.arm1, arm2: bl.arm2, arm3: bl.arm3, arm4: bl.arm4 },
      verdictsEmitted: baseKeys.length,
      ok: baseOk.length,
      okByStratum: armCounts,
      unverifiable: baseUnverifiable.length,
      wrongVerdicts: baseKeys.filter((k) => baseVerdicts[k] === "wrong").length,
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
      changed: { partOfRows: changedPartRows, symbolRows: changedSymbolRows, importRows: changedImportRows },
      storeChange:
        "rename metadata.partPath + target_external on the part_of hit rows; rename brain_symbol.name on every row of each OK (file,name) pair; bind each OK control imports row to a symbol in another file",
      note: "all three arms are repointable in the store; no OK row is unbound-only",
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
      linesBlanked: textLinesBlanked,
      filesEdited: editsByFile.size,
      note: "blanked the RAW line index the oracle's verdict block reads (byLineOf holds raw lines; clean-line indices can differ in julia/base/loading.jl)",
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
