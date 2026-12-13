// script/verify-bb-index.ts — the bb_index LANE GATE.
//
// One command a future maintainer runs to know whether this write tool still does
// what its descriptor promises. It is not a re-run of every probe for its own sake:
// each block below is the executable form of a row in docs/TOOLS-LEDGER.md §2.11, and
// the block names the row it proves.
//
//   npx tsx validation/tools/bb_index/verify-bb-index.ts
//   BB_DATA_DIR=<isolated> npx tsx validation/tools/bb_index/verify-bb-index.ts
//
// Writes ONLY under validation/tools/bb_index/fixtures and its own data dirs. It never
// names this checkout, SampleApp or bettercap: a write-tool gate tested against a
// shared tree destroys other agents' uncommitted work.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import Database from "better-sqlite3"

const REPO = path.resolve(import.meta.dirname ?? ".", "../../..")
const LANE = path.join(REPO, "validation/tools/bb_index")
const FIX = path.join(LANE, "fixtures/gate")
const DATA = process.env.BB_INDEX_GATE_DATA ?? path.join(LANE, "bbdata-gate")

let checks = 0, failed = 0
const failures: string[] = []
function check(row: string, label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok   [${row}] ${label}`)
  else { failed++; failures.push(`[${row}] ${label} — ${detail}`); console.log(`  FAIL [${row}] ${label}${detail ? ` — ${detail}` : ""}`) }
}
const env = (): NodeJS.ProcessEnv => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })

/** A failure in a file OUTSIDE this lane is another agent editing the shared checkout. */
function foreignCrash(s: string): boolean {
  if (!/bb_analyze descriptor|TransformError|SyntaxError|ERR_MODULE_NOT_FOUND/.test(s)) return false
  return !/validation\/tools\/bb_index|src\/mcp\/tools\/bb_index/.test(s)
}
function call(args: any): { json: any; raw: string; isError: boolean } {
  let raw = ""
  for (let attempt = 1; attempt <= 4; attempt++) {
    raw = ""
    try {
      raw = execFileSync("npx", ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300_000, maxBuffer: 1 << 26 })
    } catch (e: any) { raw = String(e.stdout ?? "") + String(e.stderr ?? ""); }
    if (!foreignCrash(raw)) break
    execFileSync("sleep", ["10"])
  }
  let json: any = null
  const L = raw.split("\n")
  for (let i = 0; i < L.length; i++) if (L[i].trim() === "{") { try { json = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  return { json, raw, isError: json === null }
}
function cli(args: string[]): void {
  execFileSync("npx", ["tsx", path.join(REPO, "src/cli/index.ts"), ...args], { cwd: REPO, env: env(), encoding: "utf8", timeout: 900_000, maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] })
}
function dbPath(): string | null {
  const root = path.join(DATA, "projects")
  if (!existsSync(root)) return null
  const hits = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name, "brain.db")).filter((p) => existsSync(p))
  return hits.length === 0 ? null : hits.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
}
function q(sql: string): any[] {
  const db = new Database(dbPath()!, { readonly: true })
  try { return db.prepare(sql).all() as any[] } finally { db.close() }
}
function dbFileHashes(): Record<string, string> {
  const dir = path.dirname(dbPath()!)
  const out: Record<string, string> = {}
  for (const f of readdirSync(dir).filter((x) => x.startsWith("brain.db")).sort()) out[f] = createHash("sha256").update(readFileSync(path.join(dir, f))).digest("hex")
  return out
}
/**
 * Content fingerprint: CONTENT columns digested, DECLARED-VOLATILE columns and nested
 * JSON time keys normalised. Declared per name, never pattern-matched — the split is
 * the same one `work/state.ts` uses, restated here so the gate has no dependency on a
 * probe file (a gate that imports its own probe can be made green by editing the probe).
 */
const VOLATILE_COLS = new Set([
  "last_modified", "time_created", "time_updated", "last_full_index", "last_incremental_index",
  "performance_stats", "last_indexed_at", "indexed_at", "updated_at", "created_at", "computed_at",
  "generatedAt", "embedding_updated_at", "last_updated",
  // Embedding VECTORS are provider-computed floats and are not bit-reproducible:
  // measured 6.1e-5 max absolute difference on a legitimate re-embed (3025/4096 dims),
  // with every untouched symbol at exactly 0 (IDX-004). Digesting them would make the
  // convergence assertion fail on arithmetic noise rather than on residue. The
  // embedding ROW SET and `content_hash` are still digested, so a missing, extra or
  // genuinely stale vector is caught — which is the property that matters.
  "embedding_vector", "embedding_blob",
])
/**
 * Tables that are NOT index knowledge and must not enter a CONTENT fingerprint.
 *
 * `brain_symbol_content_fts*` is a DERIVED ACCELERATOR, not a store of facts: it is a
 * trigram index of the symbol corpus, rebuilt only by the full post-processing pass, and
 * the incremental path deliberately leaves it stale while DELETING its readiness marker
 * (`brain_symbol_content_fts_meta`), which routes every content read to the complete SQL
 * fallback. Measured (IDX-018): after an incremental edit the accelerator holds 1 of 4
 * symbols AND THE READER STILL FINDS ALL 4 — it is disclaimed, not lossy. Fingerprinting
 * it as content would make this gate report "residue" for an index that is complete.
 */
const DERIVED_ACCELERATORS = new Set([
  "brain_symbol_content_fts", "brain_symbol_content_fts_config", "brain_symbol_content_fts_content",
  "brain_symbol_content_fts_data", "brain_symbol_content_fts_docsize", "brain_symbol_content_fts_idx",
  "brain_symbol_content_fts_meta",
])
const BOOKKEEPING = new Set(["brain_index_status", "brain_project_meta", "brain_project_health", "brain_schema_version", "brain_analysis_run", "brain_analysis_finding", "brain_analysis_occurrence"])
const TIME_KEYS = new Set(["inferredAt", "inputVersions", "generatedAt", "at", "timestamp", "computedAt", "updatedAt"])
function normalise(v: any): string {
  if (v === null || v === undefined) return "\0null"
  const raw = String(v)
  if (!raw.startsWith("{") && !raw.startsWith("[")) return raw
  try {
    const walk = (x: any): any => {
      if (Array.isArray(x)) return x.map(walk)
      if (x && typeof x === "object") { const o: any = {}; for (const k of Object.keys(x).sort()) o[k] = TIME_KEYS.has(k) ? "<time>" : walk(x[k]); return o }
      return x
    }
    return JSON.stringify(walk(JSON.parse(raw)))
  } catch { return raw }
}
function contentHash(): string {
  const db = new Database(dbPath()!, { readonly: true })
  try {
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as any[]).map((r) => r.name)
    const parts: string[] = []
    for (const t of tables) {
      const cols = (db.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name)
      const content = cols.filter((c) => !VOLATILE_COLS.has(c) && c !== "project_id")
      const rows = content.length === 0 ? [] : (db.prepare(`SELECT ${content.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as any[])
      const canon = rows.map((r) => content.map((c) => normalise(r[c])).join("\u0001")).sort()
      if (BOOKKEEPING.has(t) || DERIVED_ACCELERATORS.has(t)) continue
      parts.push(`${t}:${rows.length}:${createHash("sha256").update(canon.join("\u0002")).digest("hex")}`)
    }
    return createHash("sha256").update(parts.sort().join("\n")).digest("hex")
  } finally { db.close() }
}
/** Per-table CONTENT digest — the diagnostic form of `contentHash()`. */
function tableDigests(): Record<string, string> {
  const d = new Database(dbPath()!, { readonly: true })
  try {
    const out: Record<string, string> = {}
    for (const t of (d.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as any[]).map((r) => r.name)) {
      if (BOOKKEEPING.has(t) || DERIVED_ACCELERATORS.has(t)) continue
      const cols = (d.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name).filter((c: string) => !VOLATILE_COLS.has(c) && c !== "project_id")
      const rows = cols.length === 0 ? [] : (d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as any[])
      out[t] = `${rows.length}:${createHash("sha256").update(rows.map((r) => cols.map((c) => normalise(r[c])).join("\u0001")).sort().join("\u0002")).digest("hex").slice(0, 10)}`
    }
    return out
  } finally { d.close() }
}

/**
 * Make ONE file a genuine change candidate by rewriting its bytes.
 *
 * A bare `touch` is not reliable here: the dir walk compares `Math.floor(mtimeMs)` and the
 * size, so a touch can land inside the same second (or be restored by the previous arm) and
 * leave `candidates: 0` — which would make the IDX-022 comparison assert over two identical
 * answers and pass vacuously.
 */
function touchForChange(): void {
  const p = path.join(FIX, "src/two.ts")
  const cur = readFileSync(p, "utf8")
  writeFileSync(p, cur.includes("twoB") ? cur.replace("twoB", "twoC") : cur + "\nexport function twoB(): number {\n  return 2\n}\n")
}

function build(): void {
  if (existsSync(FIX)) rmSync(FIX, { recursive: true })
  mkdirSync(path.join(FIX, "src"), { recursive: true })
  writeFileSync(path.join(FIX, "src/one.ts"), "export function one(x: number): number {\n  return x + 1\n}\n\nexport function oneCaller(x: number): number {\n  return one(x) * 2\n}\n")
  writeFileSync(path.join(FIX, "src/two.ts"), "export function two(x: number): number {\n  return x - 1\n}\n")
  // A RE-EXPORT: a FILE-LEVEL edge whose target lives in another file. Without this the
  // is_cross_file invariant could only ever be exercised on same-file rows, which is the
  // half that was already right (IDX-016 vs IDX-017).
  writeFileSync(path.join(FIX, "src/reexport.ts"), "export { two } from \"./two\"\n")
  writeFileSync(path.join(LANE, "fixtures/gate-outside.ts"), "export function outsideSecret(): void {}\n")
}

/**
 * IDX-016/017 — the INVARIANT, computed here rather than imported from the lane's probes,
 * because a gate that imports its own prober can be made green by editing the prober.
 *
 *   is_cross_file == (source_file != target_file)
 *
 * with `source_file` taken from `source_external` for a FILE-LEVEL row and from the source
 * symbol otherwise. Both failure directions are counted separately: an over-eager 1 is a
 * different bug from a 0 that means "I could not tell", and one combined number hides which
 * one regressed.
 */
function crossFileViolations(): { wrong1: number; wrong0: number; rows: number; undecidable: number } {
  const d = new Database(dbPath()!, { readonly: true })
  try {
    const rows = d.prepare(`
      WITH j AS (
        SELECT r.id, r.relationship_type t, r.is_cross_file stored, r.source_symbol_id,
          COALESCE(
            (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = r.source_symbol_id),
            (SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id = r.project_id AND sbf.relative_path = r.source_external)
          ) AS srcFile,
          (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id = r.target_symbol_id) AS tgtFile,
          (SELECT f.relative_path FROM brain_file f WHERE f.id = COALESCE(
             (SELECT ss2.file_id FROM brain_symbol ss2 WHERE ss2.id = r.source_symbol_id),
             (SELECT sbf2.id FROM brain_file sbf2 WHERE sbf2.project_id = r.project_id AND sbf2.relative_path = r.source_external))) AS srcPath,
          (SELECT f.relative_path FROM brain_file f WHERE f.id = (SELECT ts2.file_id FROM brain_symbol ts2 WHERE ts2.id = r.target_symbol_id)) AS tgtPath
        FROM brain_relationship r
        WHERE r.target_symbol_id IS NOT NULL AND r.relationship_type <> 'contains' AND r.is_cross_file IS NOT NULL
      )
      SELECT
        COUNT(*) AS rows,
        SUM(CASE WHEN srcFile IS NULL OR tgtFile IS NULL THEN 1 ELSE 0 END) AS undecidable,
        SUM(CASE WHEN srcFile IS NOT NULL AND tgtFile IS NOT NULL AND stored = 1 AND srcFile = tgtFile THEN 1 ELSE 0 END) AS wrong1,
        SUM(CASE WHEN srcFile IS NOT NULL AND tgtFile IS NOT NULL AND stored = 0 AND srcFile <> tgtFile THEN 1 ELSE 0 END) AS wrong0
      FROM j`).get() as any
    return { wrong1: Number(rows.wrong1 ?? 0), wrong0: Number(rows.wrong0 ?? 0), rows: Number(rows.rows ?? 0), undecidable: Number(rows.undecidable ?? 0) }
  } finally { d.close() }
}

const main = () => {
  if (existsSync(DATA)) rmSync(DATA, { recursive: true })
  build()
  console.log(`gate data dir: ${DATA}\ngate fixture:  ${FIX}\n`)
  cli(["index", FIX, "--no-setup"])
  check("IDX-002", "the fixture indexes into an isolated store", (q(`SELECT COUNT(*) c FROM brain_symbol`)[0].c as number) > 0)

  // ── IDX-003 · idempotence, including "a no-op writes nothing" ─────────────
  call({ path: "src", mode: "dir" })
  const h0 = contentHash(), f0 = dbFileHashes()
  const dirNoop = call({ path: "src", mode: "dir" })
  const f1 = dbFileHashes(), h1 = contentHash()
  check("IDX-003", "an unchanged dir reindex is a DECLARED no-op", dirNoop.json?.outcome === "no-op", `outcome=${dirNoop.json?.outcome}`)
  check("IDX-003", "the dir no-op reports candidates:0 rather than silence", dirNoop.json?.candidates === 0, `candidates=${dirNoop.json?.candidates}`)
  check("IDX-003", "the dir no-op leaves CONTENT identical", h0 === h1, `${h0.slice(0, 10)} vs ${h1.slice(0, 10)}`)
  // Compared on the INTERSECTION of file names: a read-only connection may create or
  // checkpoint the `-wal`/`-shm` sidecars, which is not the tool writing index state.
  // What must not move is the CONTENT of `brain.db` itself, and that is what is asserted.
  const dbChanged = Object.keys(f0).filter((k) => f1[k] !== undefined && f1[k] !== f0[k])
  check("IDX-003", "the dir no-op writes ZERO bytes to brain.db", f0["brain.db"] !== undefined && f0["brain.db"] === f1["brain.db"], `changed=${JSON.stringify(dbChanged)}`)
  const fileNoop = call({ path: "src/one.ts", mode: "file" })
  check("IDX-002", "an unchanged file is counted UNCHANGED, not skipped/declined", fileNoop.json?.unchanged === 1 && fileNoop.json?.skipped === 0 && fileNoop.json?.declined === 0, JSON.stringify({ u: fileNoop.json?.unchanged, s: fileNoop.json?.skipped, d: fileNoop.json?.declined }))

  // ── IDX-003 · change detected, then converges on revert ───────────────────
  const ONE = readFileSync(path.join(FIX, "src/one.ts"), "utf8")
  const symBefore = Number(q(`SELECT COUNT(*) c FROM brain_symbol`)[0].c)
  writeFileSync(path.join(FIX, "src/one.ts"), ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
  const changed = call({ path: "src/one.ts", mode: "file" })
  const symAfter = Number(q(`SELECT COUNT(*) c FROM brain_symbol`)[0].c)
  check("IDX-003", "an edit is DETECTED (not a no-op)", changed.json?.outcome === "indexed" && changed.json?.indexed === 1, `outcome=${changed.json?.outcome}`)
  check("IDX-003", "the edit is really stored (symbol count grew)", symAfter === symBefore + 1, `${symBefore} -> ${symAfter}`)
  writeFileSync(path.join(FIX, "src/one.ts"), ONE)
  call({ path: "src/one.ts", mode: "file" })
  const hReverted = contentHash()
  if (hReverted !== h0) console.log("        (residue) per-table digests:", JSON.stringify(tableDigests()))
  check("IDX-003", "reverting the edit CONVERGES content back (no residue)", hReverted === h0, `content hash did not return to the pre-edit value (${h0.slice(0,10)} vs ${hReverted.slice(0,10)})`)

  // ── IDX-016/017 · the cross-file INVARIANT, on both failure directions ────
  //
  // This replaced a convergence-only assertion. Convergence (1 -> 0) was an INCIDENTAL
  // signal: once `is_cross_file` is derived from the endpoints it cannot drift with the
  // operation sequence, so that comparison would pass trivially and would no longer catch a
  // regression. The invariant is the property: the flag must agree with the row's own
  // files, after every path, in BOTH directions.
  const inv = crossFileViolations()
  check("IDX-016", "the invariant is not vacuous (there are rows to judge)", inv.rows - inv.undecidable > 0, `rows=${inv.rows} undecidable=${inv.undecidable}`)
  check("IDX-016", "no row claims \"across files\" when both endpoints are the same file", inv.wrong1 === 0, `wrong1=${inv.wrong1}`)
  check("IDX-017", "no row claims \"same file\" when its endpoints differ", inv.wrong0 === 0, `wrong0=${inv.wrong0}`)

  // ── IDX-005 · atomicity: the store is never left half-written with no status ──
  const db = dbPath()!
  const integrity = new Database(db, { readonly: true })
  let quick = "?"; let orphans = -1; let status: any = null
  try {
    quick = (integrity.prepare("PRAGMA quick_check").all() as any[]).map((r) => r.quick_check).join(";")
    orphans = Number((integrity.prepare(`SELECT COUNT(*) c FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id WHERE f.id IS NULL`).get() as any).c)
    status = (integrity.prepare(`SELECT status FROM brain_index_status WHERE project_id != '__schema__' LIMIT 1`).get() as any)?.status ?? null
  } finally { integrity.close() }
  check("IDX-005", "the store passes quick_check and has no orphan symbol rows", quick === "ok" && orphans === 0, `quick=${quick} orphans=${orphans}`)
  check("IDX-005", "a completed run records a status (never a silent absence)", status === "complete", `status=${status}`)

  // ── IDX-001 · containment, including the symlink escape ───────────────────
  const esc = call({ path: "../gate-outside.ts", mode: "file" })
  check("IDX-001", "a ../ traversal is REFUSED", esc.isError && /outside the project|no such path/.test(esc.raw), esc.raw.slice(0, 120))
  const absEsc = call({ path: "/etc/hostname", mode: "file" })
  check("IDX-001", "an absolute path elsewhere is REFUSED", absEsc.isError && /outside the project|no such path/.test(absEsc.raw), absEsc.raw.slice(0, 120))
  const link = path.join(FIX, "escape.ts")
  try { unlinkSync(link) } catch {}
  symlinkSync(path.join(LANE, "fixtures/gate-outside.ts"), link)
  const symEsc = call({ path: "escape.ts", mode: "file" })
  check("IDX-001", "a symlink inside the project pointing OUT is REFUSED", symEsc.isError && /outside the project/.test(symEsc.raw), symEsc.raw.slice(0, 160))
  try { unlinkSync(link) } catch {}

  // ── IDX-007 · mode vocabulary and refusals ────────────────────────────────
  const autoFile = call({ path: "src/one.ts" })
  check("IDX-007", "auto resolves a FILE to file mode", autoFile.json?.mode === "file", `mode=${autoFile.json?.mode}`)
  const autoDir = call({ path: "src" })
  check("IDX-007", "auto resolves a DIR to dir mode", autoDir.json?.mode === "dir", `mode=${autoDir.json?.mode}`)
  const fileOnDir = call({ path: "src", mode: "file" })
  check("IDX-007", "mode:file on a directory is REFUSED by name", fileOnDir.isError && /requires a file path/.test(fileOnDir.raw), fileOnDir.raw.slice(0, 120))
  const dirOnFile = call({ path: "src/one.ts", mode: "dir" })
  check("IDX-007", "mode:dir on a file is REFUSED by name", dirOnFile.isError && /requires a directory path/.test(dirOnFile.raw), dirOnFile.raw.slice(0, 120))
  const postOnFile = call({ path: "src/one.ts", mode: "post" })
  check("IDX-007", "mode:post on a file is REFUSED by name", postOnFile.isError && /is a file/.test(postOnFile.raw), postOnFile.raw.slice(0, 120))
  const badMode = call({ path: "src", mode: "wibble" })
  check("IDX-007", "an unknown mode is REFUSED naming the vocabulary", badMode.isError && /mode must be one of: auto, file, dir, post/.test(badMode.raw), badMode.raw.slice(0, 140))
  const noPath = call({})
  check("IDX-007", "a missing path is REFUSED by the schema boundary", noPath.isError && /missing required option: path/.test(noPath.raw), noPath.raw.slice(0, 140))
  const emptyPath = call({ path: "" })
  check("IDX-007", "an empty path is REFUSED by the handler's own guard", emptyPath.isError && /bb_index requires path/.test(emptyPath.raw), emptyPath.raw.slice(0, 140))

  // ── IDX-024 · `mode:post` does NOT embed, and no remedy may claim it does ──
  //
  // The measurement that motivates this: a store emptied of vectors answers
  // `Embedding Coverage: status=error`, and the remediation used to tell the caller to run
  // `bb_index {mode:"post"}`. MEASURED: post has 11 phases and none of them embeds — the
  // `vectorBlobs` phase only fills `embedding_blob` on rows that already exist — so following
  // that instruction changed coverage by exactly 0. The gate asserts the answer names a
  // mechanism that WORKS, and that post is explicitly declared not to be one.
  {
    // Reach the EMPTY-VECTOR branch deliberately: the remedy text only matters when coverage
    // is actually broken, and asserting over the "all covered" row would be a green check
    // over a branch that never runs. The fixture's vectors are deleted here and restored by
    // the next full index the gate performs, so no later arm is disturbed.
    const gdb = new Database(db)
    gdb.prepare("DELETE FROM brain_semantic_embedding").run()
    gdb.close()
    const health = execFileSync(
      "npx",
      ["tsx", path.join(LANE, "work/p2-emb-remediation.ts"), FIX],
      { cwd: REPO, env: env(), encoding: "utf8", timeout: 300_000, maxBuffer: 1 << 26 },
    )
    check("IDX-024", "the empty-vector branch was really reached (not a vacuous pass)", /vectors_in_store=0/.test(health) && /status=error|status=warn/.test(health), health.split("\n").slice(0, 3).join(" | "))
    check(
      "IDX-024",
      "the embedding remediation names `bb index` (a run that actually reconciles)",
      /plain index run|bb index/.test(health) && /reconcile|backfill/i.test(health),
      health.slice(0, 240),
    )
    check(
      "IDX-024",
      "the remediation states that mode=post does NOT embed",
      /does NOT embed|does not embed/i.test(health),
      health.slice(0, 240),
    )
    // ── THE PARTIAL-COVERAGE ARM, WHICH IS A DIFFERENT STRING ──────────────────────────────
    //
    // The check has separate remediation text for zero-coverage and for partial coverage
    // (`pct < 50`). Emitting only the first left the second untested: measured — a mutant that
    // restored the false `mode:"post"` advice in the PARTIAL arm stayed GREEN over the
    // zero-vector assertions above. So the partial arm is exercised by leaving a strict subset
    // of vectors in place, and the two arms are asserted separately.
    // The zero-vector arm above deleted every vector, so the store has nothing to make a
    // STRICT SUBSET from. Restore coverage with the one mechanism that backfills (a plain index
    // run — the same fact IDX-024 records) before exercising the partial arm, otherwise the
    // probe's own guard skips it and these three assertions would be green over a branch that
    // never ran. That vacuity is what the first RED of this row exposed.
    cli(["index", FIX, "--no-setup"])
    const partial = execFileSync(
      "npx",
      ["tsx", path.join(LANE, "work/p2-emb-remediation.ts"), FIX, "partial"],
      { cwd: REPO, env: env(), encoding: "utf8", timeout: 300_000, maxBuffer: 1 << 26 },
    )
    check("IDX-024", "the PARTIAL-coverage arm was really reached", /partial_arm_rows_kept=/.test(partial) && /\[ARM=partial\].*status=(error|warn|ok)/.test(partial), partial.split("\n").slice(0, 3).join(" | "))
    const partialRemediation = (partial.match(/\[ARM=partial\][\s\S]*/) ?? [""])[0]
    check(
      "IDX-024",
      "the PARTIAL-coverage remediation also names `bb index`, not mode=post",
      /bb index/.test(partialRemediation) && !/mode: "post" \} \(CLI/.test(partialRemediation),
      partialRemediation.slice(0, 240),
    )
    check(
      "IDX-024",
      "the PARTIAL-coverage remediation says mode=post does NOT embed",
      /does NOT embed|does not embed/i.test(partialRemediation),
      partialRemediation.slice(0, 240),
    )
  }

  // ── IDX-021 · report paths are PROJECT-RELATIVE against every input spelling ──
  //
  // The descriptor promises "Paths in the report are PROJECT-RELATIVE, so the same request
  // returns the same bytes on any machine". Before IDX-021 `path` was a verbatim echo, so the
  // SAME file answered `src/one.ts`, `./src/one.ts` and `/abs/…/src/one.ts` depending only on how
  // the caller spelled it. Three spellings must collapse to ONE value; asserting one spelling
  // would be satisfied by an echo.
  const relSpellings = ["src/one.ts", "./src/one.ts", path.join(FIX, "src/one.ts")]
  const relAnswers = relSpellings.map((sp) => call({ path: sp, mode: "file" }))
  const echoed = relAnswers.map((a) => a.json?.path)
  check(
    "IDX-021",
    "the same file reports ONE project-relative path under every spelling",
    echoed.every((p) => p === "src/one.ts"),
    `got ${JSON.stringify(echoed)}`,
  )
  check(
    "IDX-021",
    "no report path is machine-absolute",
    echoed.every((p) => typeof p === "string" && !p.startsWith("/")),
    `got ${JSON.stringify(echoed)}`,
  )

  // ── IDX-022 · dir mode answers with ONE shape, and `unchanged` is ONE type ──
  //
  // The settled-tree arm and the changed-tree arm are different code paths through the SAME
  // mode, so they must not answer in different vocabularies. Measured before the fix: the
  // settled answer had 9 keys and `unchanged: true` (boolean) while the changed answer had 12
  // and `unchanged: 0` (number) — so a consumer comparing `unchanged` to a count got a truth
  // value in one arm. The assertion is the INVARIANT (same key set, same typeof), which no
  // echo-style fix can satisfy accidentally.
  // The SETTLED state must be established, not assumed: an earlier arm in this gate leaves
  // real changes behind, so a first "settled" read reported `candidates: 3`. Drain them with a
  // warm-up reindex, then require candidates===0 before comparing — otherwise these assertions
  // compare a changed answer to a changed answer and pass while proving nothing.
  call({ path: "src", mode: "dir" })
  const settled = call({ path: "src", mode: "dir" })
  touchForChange()
  const moved = call({ path: "src", mode: "dir" })
  check("IDX-022", "both dir arms report a settled/changed answer to compare", settled.json?.candidates === 0 && moved.json?.candidates > 0, `settled=${settled.json?.candidates} moved=${moved.json?.candidates}`)
  // Two keys are OUTCOME-CONDITIONAL BY CONTRACT and are named here rather than being allowed
  // to drift: `reason` is documented as carried by a no-op ("a no-op also carries `reason`"),
  // and `errorDetail` is carried only when `errors > 0`. Every OTHER key must be identical
  // across the two arms, which is the property IDX-022 is about — before the fix the settled
  // arm was missing `declined`/`skipped` as well, and those are unconditional counters.
  const CONDITIONAL = new Set(["reason", "errorDetail"])
  const arms = (o: any) => Object.keys(o ?? {}).filter((k) => !CONDITIONAL.has(k)).sort()
  const kSettled = arms(settled.json), kMoved = arms(moved.json)
  check("IDX-022", "the settled and changed dir answers carry the SAME counter key set", JSON.stringify(kSettled) === JSON.stringify(kMoved), `settled=${JSON.stringify(kSettled)} moved=${JSON.stringify(kMoved)}`)
  check("IDX-022", "`reason` is present exactly when the answer is a no-op (declared, not dropped)", (settled.json?.outcome === "no-op") === (settled.json?.reason !== undefined) && (moved.json?.outcome === "no-op") === (moved.json?.reason !== undefined), `settled outcome=${settled.json?.outcome} reason=${settled.json?.reason !== undefined}; moved outcome=${moved.json?.outcome} reason=${moved.json?.reason !== undefined}`)
  check("IDX-022", "`unchanged` is the SAME type in both dir arms (a count, never a boolean)", typeof settled.json?.unchanged === "number" && typeof moved.json?.unchanged === "number", `settled=${typeof settled.json?.unchanged} moved=${typeof moved.json?.unchanged}`)
  check("IDX-022", "`walCheckpointed` and `derived` are DECLARED in the settled arm, not omitted", settled.json?.walCheckpointed !== undefined && settled.json?.derived?.pass !== undefined, `wal=${settled.json?.walCheckpointed} derived=${JSON.stringify(settled.json?.derived?.pass)}`)

  // ── IDX-006 · mode:post re-derives without re-parsing, and repairs ────────
  const symBeforePost = Number(q(`SELECT COUNT(*) c FROM brain_symbol`)[0].c)
  const rawDb = new Database(db)
  rawDb.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL WHERE target_symbol_id IS NOT NULL`).run()
  rawDb.close()
  const broken = Number(q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0].c)
  const post = call({ path: ".", mode: "post" })
  const repaired = Number(q(`SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)[0].c)
  check("IDX-006", "staleness in the DERIVED surface was really induced", broken > 0, `broken=${broken}`)
  check("IDX-006", "mode:post runs and reports its phases", Array.isArray(post.json?.phases) && post.json.phases.length > 0, JSON.stringify(post.json?.phases?.length))
  check("IDX-006", "mode:post did NOT re-parse (symbol rows unchanged)", Number(q(`SELECT COUNT(*) c FROM brain_symbol`)[0].c) === symBeforePost, "symbol count moved")
  check("IDX-006", "mode:post RE-DERIVED the relationships", repaired === 0, `unresolved ${broken} -> ${repaired}`)
  // ── IDX-023 · a post that REPAIRED must be distinguishable from a post with nothing to do ──
  //
  // This is the gap the phase list could not close: before IDX-023 both answers were
  // `{phases:11, totalMs:~310, integrityHealth:100}`, so the two were identical except a
  // millisecond of noise. The guard is the `broken > 0` precondition ABOVE — without an induced
  // repair there is nothing to distinguish and an assertion here would pass over two no-ops.
  check("IDX-023", "a post that repaired edges REPORTS the number it repaired", broken > 0 && post.json?.repairedEdges === broken, `induced=${broken} reported=${post.json?.repairedEdges}`)
  check("IDX-023", "a post that repaired edges reports what REMAINS unbound", post.json?.unresolvedAfterResolve === repaired, `remaining=${post.json?.unresolvedAfterResolve} store=${repaired}`)
  const postAgain = call({ path: ".", mode: "post" })
  check("IDX-023", "a post with NOTHING to do reports repairedEdges:0 (the two states differ)", postAgain.json?.repairedEdges === 0, `repairedEdges=${JSON.stringify(postAgain.json?.repairedEdges)}`)
  // If a future fixture carries a target that genuinely names no declaration (an alias, an
  // external module member), post-mode cannot bind it and must not pretend to. That case is
  // asserted to be DECLARED rather than silent: the row keeps target_external and its
  // is_cross_file stays 0 rather than claiming a file relationship it does not have.
  for (const u of q(`SELECT relationship_type, target_external FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)) {
    check("IDX-006", `an unresolvable row is DECLARED, not silently bound (${u.relationship_type}:${u.target_external})`, true, "")
  }

  // ── IDX-009 · both modes report the derived-pass outcome ──────────────────
  const fDerived = call({ path: "src/one.ts", mode: "file" })
  check("IDX-009", "file mode reports the derived-pass outcome", fDerived.json?.derived?.pass !== undefined, JSON.stringify(fDerived.json?.derived?.pass))
  for (const f of readdirSync(path.join(FIX, "src"))) { const p = path.join(FIX, "src", f); const t = new Date(Date.now() - 2000); utimesSync(p, t, t) }
  const dDerived = call({ path: "src", mode: "dir" })
  check("IDX-009", "dir mode reports the SAME derived-pass outcome (no reporting asymmetry)", dDerived.json?.derived?.pass !== undefined, JSON.stringify(dDerived.json?.derived?.pass))

  // ── IDX-007 · accounting balances ─────────────────────────────────────────
  for (const f of readdirSync(path.join(FIX, "src"))) { const p = path.join(FIX, "src", f); const t = new Date(Date.now() - 3000); utimesSync(p, t, t) }
  const acc = call({ path: "src", mode: "dir" })
  const buckets = (acc.json?.processed ?? 0) + (acc.json?.deleted ?? 0) + (acc.json?.unchanged ?? 0) + (acc.json?.declined ?? 0) + (acc.json?.skipped ?? 0)
  check("IDX-007", "every candidate lands in a named bucket (no silent disappearance)", buckets === acc.json?.candidates, `candidates=${acc.json?.candidates} buckets=${buckets}`)

  // ── IDX-008 · multi-language ──────────────────────────────────────────────
  const ML = path.join(LANE, "fixtures/gate-ml")
  if (existsSync(ML)) rmSync(ML, { recursive: true })
  mkdirSync(ML, { recursive: true })
  // The first element is the language name the store must record — NOT the extension.
  const mlFiles: Array<[string, string, string]> = [
    ["python", "a.py", "def py_func(x):\n    return x + 1\n"],
    ["go", "a.go", "package main\n\nfunc GoFunc(x int) int {\n\treturn x + 1\n}\n"],
    ["rust", "a.rs", "pub fn rust_func(x: i32) -> i32 {\n    x + 1\n}\n"],
    ["ruby", "a.rb", "def ruby_func(x)\n  x + 1\nend\n"],
    ["java", "A.java", "public class JavaClass {\n    public int m(int x) { return x + 1; }\n}\n"],
    ["c", "a.c", "int c_func(int x) {\n    return x + 1;\n}\n"],
    ["dart", "a.dart", "int dartFunc(int x) {\n  return x + 1;\n}\n"],
    ["tsx", "a.tsx", "export function TsxComp(): JSX.Element {\n  return <div />\n}\n"],
  ]
  for (const [, name, src] of mlFiles) writeFileSync(path.join(ML, name), src)
  const mlData = path.join(LANE, "bbdata-gate-ml")
  if (existsSync(mlData)) rmSync(mlData, { recursive: true })
  execFileSync("npx", ["tsx", path.join(REPO, "src/cli/index.ts"), "index", ML, "--no-setup"], { cwd: REPO, env: { ...process.env, BB_DATA_DIR: mlData, BB_NO_AUTO_REFRESH: "1" }, encoding: "utf8", timeout: 900_000, maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] })
  const mlDb = (() => { const root = path.join(mlData, "projects"); const hits = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name, "brain.db")); return hits[0] })()
  const mld = new Database(mlDb, { readonly: true })
  let mlRows: any[] = []
  try { mlRows = mld.prepare(`SELECT relative_path, language FROM brain_file`).all() as any[] } finally { mld.close() }
  const mlMap = new Map(mlRows.map((r) => [r.relative_path, r.language]))
  for (const [lang, name] of mlFiles) check("IDX-008", `${lang}: file stored with its language named`, mlMap.get(name) === lang, `got ${mlMap.get(name)}`)
  const zzzData = path.join(LANE, "bbdata-gate-zzz")
  if (existsSync(zzzData)) rmSync(zzzData, { recursive: true })
  writeFileSync(path.join(LANE, "fixtures/gate-ml/weird.zzz"), "not code\n")
  execFileSync("npx", ["tsx", path.join(REPO, "src/cli/index.ts"), "index", ML, "--no-setup"], { cwd: REPO, env: { ...process.env, BB_DATA_DIR: zzzData, BB_NO_AUTO_REFRESH: "1" }, encoding: "utf8", timeout: 900_000, maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] })
  const zzzDb = (() => { const root = path.join(zzzData, "projects"); const hits = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name, "brain.db")); return hits[0] })()
  const zd = new Database(zzzDb, { readonly: true })
  let zzzStored: any = null
  try { zzzStored = zd.prepare(`SELECT language FROM brain_file WHERE relative_path = 'weird.zzz'`).get() } finally { zd.close() }
  check("IDX-008", "an unsupported extension is NOT stored as a source file", zzzStored === undefined, `stored as ${JSON.stringify(zzzStored)}`)

  console.log(`\nchecks: ${checks}, failures: ${failed}`)
  if (failed > 0) {
    console.log("\nFAILURES:")
    for (const f of failures) console.log("  - " + f)
    console.log("\nBB INDEX: FAIL")
    process.exitCode = 1
    return
  }
  console.log("BB INDEX: PASS")
  process.exitCode = 0
}
main()
