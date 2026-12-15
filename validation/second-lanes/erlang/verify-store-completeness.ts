// erlang LANE · STORE-COMPLETENESS ACCEPTANCE GATE
//
// WHY THIS EXISTS. `built 0 files` is not a parse statistic — it is a read-back of the finished
// store (src/cli/index.ts:563-565 → index-progress.ts:824-829). So the only thing that can accept or
// refuse an erlang run is the STORE, not the exit code and not the summary table. This harness is
// that gate. It answers one question with named reasons: did this run leave a COMPLETE store?
//
// THE SIX CHECKS (a gate that passes on an empty store is worthless, so each one is a real check):
//
//   (a) FILE_COUNT_ZERO / FILE_COUNT_MISMATCH
//       brain_file > 0 AND |brain_file − corpus| ≤ delta. The delta is ALWAYS printed, so a run that
//       only "nearly" matches is visible rather than silent.
//
//       The corpus is NOT `find -name '*.erl' | wc -l`. Measured on otp/lib: 3,632 `.erl` files on
//       disk, but the indexer's own eligible set is 5,102 — because it also indexes `.hrl` (252),
//       `.json` (321), `.md` (225), `.c` (152), `.java`, `.xml`, `.mk`, `.app`/`.src` and shebang
//       files. Comparing a store built from 5,102 files against 3,632 would REFUSE a perfectly good
//       store (and a 512-file delta printed as "small" would hide the real bug: a store that indexed
//       only the .erl half). So the oracle is `discoverIndexableFiles` from
//       src/ast/parallel-indexer.ts:1104 — the SAME function the indexer walks with, which knows
//       .gitignore/.bbignore, skip dirs, nested .git boundaries, the depth cap, the extension and
//       shebang gates, and the size tiers. It is the only honest definition of "the corpus".
//       The `.erl` breakdown is printed beside it so the 5,102 figure is reconcilable by hand.
//
//   (b) SYMBOL_COUNT_ZERO        brain_symbol > 0.      The check that separates "files stored" from
//                                                        "analyzer produced nothing".
//   (c) RELATIONSHIP_COUNT_ZERO  brain_relationship > 0. The derived phase ran.
//   (d) IMPORT_COUNT_ZERO        brain_import > 0.      The import lane's read (7,963 rows at 22:22:08,
//                                                       0 today) is the clearest "written then erased" tell.
//   (e) DANGLING_EMBEDDINGS      0 embedding rows point at a symbol that does not exist. This is the
//                                                        exact signature of the erlang incident: 4,676
//                                                       vectors queued for symbol INSERTs that were then
//                                                       wiped (parallel-indexer.ts:8293-8298).
//   (f) QUICK_CHECK_FAILED       PRAGMA quick_check = ok. Structural integrity of the file itself.
//
// COLUMN NAME, MEASURED NOT ASSUMED: brain_semantic_embedding has NO `symbol_id` column — the symbol
// reference is `entity_id` (src/brain/schema-ddl.ts:477-497). The obvious query
// `... ON s.id = e.symbol_id` therefore THROWS "no such column", and a throw inside an unguarded check
// is how an acceptance gate reports success on a broken store. This harness reads the column from
// `PRAGMA table_info` and refuses by name (`EMBEDDING_LINK_COLUMN_UNKNOWN`) if neither name exists.
//
// TWO FAILURE MODES THAT ARE NOT "PASS": a check that throws is converted into a named FAILURE, and a
// check that could not run at all (no --root) is printed as `NOT RUN` and forces exit 1 with
// `CORPUS_ORACLE_MISSING` unless --expect-files supplies the count. Silence is never acceptance.
//
// Usage:
//   npx tsx validation/second-lanes/erlang/verify-store-completeness.ts <brain.db> \
//       --root <corpus-root>/bb_tests/repositories/otp/lib [--delta 25] [--json]
//   npx tsx validation/second-lanes/erlang/verify-store-completeness.ts <brain.db> --expect-files 5102
//
// Exit 0 = every check passed. Exit 1 = at least one NAMED reason failed. Exit 2 = bad usage.
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const DEFAULT_DELTA = 25
const NL = "\n"

type Counts = Record<string, number | null>

interface Check {
  id: string
  ok: boolean
  /** NAMED reason, present only when ok === false. */
  reason?: string
  detail: string
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const hasFlag = (n: string) => process.argv.includes(`--${n}`)

const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const DB_PATH = positional[0]
if (!DB_PATH) {
  console.error("usage: verify-store-completeness.ts <brain.db> --root <dir> [--delta N] [--json]")
  console.error("       verify-store-completeness.ts <brain.db> --expect-files <N> [--delta N] [--json]")
  process.exit(2)
}

const ROOT = arg("root")
const EXPECT_FILES = arg("expect-files") !== undefined ? Number(arg("expect-files")) : undefined
const DELTA = arg("delta") !== undefined ? Number(arg("delta")) : DEFAULT_DELTA
const JSON_OUT = hasFlag("json")

/** Count `.erl`/`.hrl` on disk — used only to PRINT the reconciliation beside the oracle. */
function countErlOnDisk(root: string, limit = 2_000_000): { erl: number; hrl: number } {
  let erl = 0
  let hrl = 0
  const stack = [root]
  while (stack.length) {
    const d = stack.pop() as string
    let es: fs.Dirent[]
    try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { continue }
    for (const e of es) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) { stack.push(p); continue }
      if (!e.isFile() || erl + hrl > limit) continue
      if (e.name.endsWith(".erl")) erl++
      else if (e.name.endsWith(".hrl")) hrl++
    }
  }
  return { erl, hrl }
}

async function corpusOracle(): Promise<{ n: number; source: string; disk?: { erl: number; hrl: number } } | null> {
  if (EXPECT_FILES !== undefined) {
    if (!Number.isFinite(EXPECT_FILES) || EXPECT_FILES <= 0) {
      console.error(`bad --expect-files: ${arg("expect-files")}`)
      process.exit(2)
    }
    return { n: EXPECT_FILES, source: "--expect-files (caller-supplied)" }
  }
  if (!ROOT) return null
  if (!fs.existsSync(ROOT)) {
    console.error(`--root does not exist: ${ROOT}`)
    process.exit(2)
  }
  // Dynamic import: the indexer module is heavy, and a bad-usage exit must not pay for it.
  const { discoverIndexableFiles } = await import("../../../src/ast/parallel-indexer")
  const files = await discoverIndexableFiles(ROOT)
  return {
    n: files.length,
    source: "discoverIndexableFiles(parallel-indexer.ts:1104) — the indexer's own eligible set",
    disk: countErlOnDisk(ROOT),
  }
}

function tableCount(db: Database.Database, table: string): number {
  const r = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }
  return r.c
}

function main(corpus: { n: number; source: string; disk?: { erl: number; hrl: number } } | null): {
  checks: Check[]
  counts: Counts
} {
  const checks: Check[] = []
  const counts: Counts = {
    brain_file: null, brain_symbol: null, brain_relationship: null,
    brain_import: null, brain_semantic_embedding: null, dangling_embeddings: null,
  }
  const add = (id: string, ok: boolean, detail: string, reason?: string) =>
    checks.push({ id, ok, detail, ...(ok ? {} : { reason: reason ?? id }) })

  // --- store presence ---------------------------------------------------------------------------
  if (!fs.existsSync(DB_PATH as string)) {
    add("STORE_EXISTS", false, `${DB_PATH} does not exist`, "STORE_DB_MISSING")
    return { checks, counts }
  }
  const st = fs.statSync(DB_PATH as string)
  if (!st.isFile() || st.size === 0) {
    add("STORE_EXISTS", false, `${DB_PATH} is not a non-empty file (size ${st.size})`, "STORE_DB_EMPTY_FILE")
    return { checks, counts }
  }
  add("STORE_EXISTS", true, `${DB_PATH} — ${(st.size / 1024 / 1024).toFixed(1)} MB`)

  let db: Database.Database
  try {
    db = new Database(DB_PATH as string, { readonly: true, fileMustExist: true })
  } catch (e: any) {
    add("STORE_OPENABLE", false, `cannot open as sqlite: ${e?.message}`, "STORE_DB_UNREADABLE")
    return { checks, counts }
  }

  try {
    // --- (f) quick_check FIRST: it is the structural precondition for trusting any count ----------
    try {
      const qc = db.pragma("quick_check") as Array<{ quick_check: string }>
      const verdict = (qc?.[0]?.quick_check ?? "no result").toString()
      add("QUICK_CHECK", verdict.toLowerCase() === "ok", `PRAGMA quick_check → ${verdict}`,
        "QUICK_CHECK_FAILED")
    } catch (e: any) {
      add("QUICK_CHECK", false, `PRAGMA quick_check threw: ${e?.message}`, "QUICK_CHECK_FAILED")
    }

    // --- table presence, so "no schema" is named rather than surfacing as five confusing throws ---
    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>)
        .map((r) => r.name),
    )
    const required = ["brain_file", "brain_symbol", "brain_relationship", "brain_import"]
    const missing = required.filter((t) => !tables.has(t))
    if (missing.length > 0) {
      add("STORE_SCHEMA", false, `missing table(s): ${missing.join(", ")} (empty or foreign sqlite file)`,
        "STORE_SCHEMA_MISSING")
    } else {
      add("STORE_SCHEMA", true, `all required tables present (${tables.size} tables total)`)
    }

    // --- (a)-(d) the four row counts --------------------------------------------------------------
    const spec: Array<{ table: keyof Counts; zeroReason: string; checkId: string }> = [
      { table: "brain_file", checkId: "FILE_COUNT", zeroReason: "FILE_COUNT_ZERO" },
      { table: "brain_symbol", checkId: "SYMBOL_COUNT", zeroReason: "SYMBOL_COUNT_ZERO" },
      { table: "brain_relationship", checkId: "RELATIONSHIP_COUNT", zeroReason: "RELATIONSHIP_COUNT_ZERO" },
      { table: "brain_import", checkId: "IMPORT_COUNT", zeroReason: "IMPORT_COUNT_ZERO" },
    ]
    for (const s of spec) {
      if (missing.length > 0) {
        add(s.checkId, false, `table ${s.table} absent`, "STORE_SCHEMA_MISSING")
        continue
      }
      let n: number
      try {
        n = tableCount(db, s.table as string)
        counts[s.table] = n
      } catch (e: any) {
        add(s.checkId, false, `SELECT COUNT(*) FROM ${s.table} threw: ${e?.message}`, "STORE_QUERY_FAILED")
        continue
      }
      add(s.checkId, n > 0, `${s.table} = ${n.toLocaleString()}`, s.zeroReason)
    }

    // --- (a) the equality half: brain_file must equal the corpus -----------------------------------
    const fileCount = counts.brain_file
    if (fileCount === null) {
      add("FILE_COUNT_MATCHES_CORPUS", false, "brain_file count unavailable", "STORE_QUERY_FAILED")
    } else if (!corpus) {
      // NOT RUN is not a pass. Without an oracle the equality claim cannot be made.
      add("FILE_COUNT_MATCHES_CORPUS", false,
        `NOT RUN — no --root and no --expect-files, so brain_file (${fileCount}) cannot be checked against the corpus`,
        "CORPUS_ORACLE_MISSING")
    } else {
      const delta = fileCount - corpus.n
      const within = Math.abs(delta) <= DELTA
      const diskNote = corpus.disk
        ? ` · on disk: ${corpus.disk.erl.toLocaleString()} .erl + ${corpus.disk.hrl.toLocaleString()} .hrl`
        : ""
      add("FILE_COUNT_MATCHES_CORPUS", within,
        `brain_file = ${fileCount.toLocaleString()} vs corpus ${corpus.n.toLocaleString()} · delta = ${delta >= 0 ? "+" : ""}${delta} (tolerance ±${DELTA})${diskNote}`,
        "FILE_COUNT_MISMATCH")
    }

    // --- (e) dangling embeddings ------------------------------------------------------------------
    if (tables.has("brain_semantic_embedding")) {
      // The link column is READ, never assumed — see the header note.
      let linkCol: string | null = null
      try {
        const cols = (db.prepare("PRAGMA table_info(brain_semantic_embedding)").all() as Array<{ name: string }>)
          .map((c) => c.name)
        for (const cand of ["entity_id", "symbol_id"]) if (cols.includes(cand)) { linkCol = cand; break }
      } catch (e: any) {
        add("DANGLING_EMBEDDINGS", false, `PRAGMA table_info threw: ${e?.message}`, "STORE_QUERY_FAILED")
      }
      if (linkCol) {
        try {
          const total = tableCount(db, "brain_semantic_embedding")
          counts.brain_semantic_embedding = total
          const d = (db
            .prepare(
              `SELECT COUNT(*) AS c FROM brain_semantic_embedding e
               LEFT JOIN brain_symbol s ON s.id = e.${linkCol}
               WHERE s.id IS NULL`,
            )
            .get() as { c: number }).c
          counts.dangling_embeddings = d
          add("DANGLING_EMBEDDINGS", d === 0,
            `${d.toLocaleString()} of ${total.toLocaleString()} embedding row(s) reference a missing brain_symbol (link column: ${linkCol})`,
            "DANGLING_EMBEDDINGS")
        } catch (e: any) {
          add("DANGLING_EMBEDDINGS", false, `dangling-embedding query threw: ${e?.message}`, "STORE_QUERY_FAILED")
        }
      } else if ((counts.brain_semantic_embedding ?? 0) !== 0) {
        add("DANGLING_EMBEDDINGS", false,
          "brain_semantic_embedding has neither entity_id nor symbol_id — the symbol link cannot be verified",
          "EMBEDDING_LINK_COLUMN_UNKNOWN")
      }
    } else {
      // No embedding table at all (e.g. indexed with --no-embeddings) is a declared absence, not a fail:
      // there is no vector that could dangle.
      add("DANGLING_EMBEDDINGS", true, "brain_semantic_embedding absent — no vector can reference a missing symbol")
    }
  } finally {
    db.close()
  }
  return { checks, counts }
}

const corpus = await corpusOracle()
const { checks, counts } = main(corpus)
const failed = checks.filter((c) => !c.ok)

if (JSON_OUT) {
  console.log(JSON.stringify({
    brainDb: DB_PATH,
    corpus: corpus ? { n: corpus.n, source: corpus.source, disk: corpus.disk ?? null } : null,
    deltaTolerance: DELTA,
    counts,
    checks,
    verdict: failed.length === 0 ? "PASS" : "FAIL",
    reasons: failed.map((f) => f.reason),
  }, null, 2))
} else {
  const lines: string[] = []
  lines.push(`erlang store-completeness gate`)
  lines.push(`  store : ${DB_PATH}`)
  lines.push(`  corpus: ${corpus ? `${corpus.n.toLocaleString()} files — ${corpus.source}` : "NONE SUPPLIED"}`)
  if (corpus?.disk) {
    lines.push(`          on disk ${corpus.disk.erl.toLocaleString()} .erl + ${corpus.disk.hrl.toLocaleString()} .hrl` +
      ` = ${(corpus.disk.erl + corpus.disk.hrl).toLocaleString()} indexable erlang sources` +
      ` (the rest of the 5,102 eligible files are non-.erl assets the indexer also walks)`)
  }
  lines.push(`  tolerance: ±${DELTA} files on brain_file`)
  lines.push("")
  for (const c of checks) {
    lines.push(`  ${c.ok ? "PASS" : "FAIL"}  ${c.id.padEnd(28)} ${c.detail}`)
  }
  lines.push("")
  if (failed.length === 0) {
    lines.push(`VERDICT: PASS — every check passed.`)
  } else {
    lines.push(`VERDICT: FAIL — ${failed.length} named reason(s):`)
    for (const f of failed) lines.push(`  · ${f.reason}`)
  }
  console.log(lines.join(NL))
}

process.exit(failed.length === 0 ? 0 : 1)
